using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using LockerSmart.Application.Interfaces;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.Extensions.Options;

namespace LockerSmart.API.TiempoReal;

/// <summary>
/// Conexiones WebSocket abiertas por la app (ruta <c>/ws</c>).
/// <para>Protocolo (JSON de texto):</para>
/// <list type="bullet">
/// <item>cliente → <c>{"tipo":"auth","token":"&lt;jwt&gt;"}</c> en los primeros 5 s (el token
/// no viaja en la URL para que no quede en bitácoras).</item>
/// <item>servidor → <c>{"tipo":"bienvenida","datos":{usuarioId,expiraUtc},"servidorUtc"}</c></item>
/// <item>cliente → <c>{"tipo":"ping","t":&lt;n&gt;}</c>; servidor → <c>{"tipo":"pong","t":n,"servidorUtc"}</c></item>
/// <item>servidor → <c>{"tipo":"comando"|"renta"|"locker","datos":{...},"servidorUtc"}</c></item>
/// </list>
/// Al vencer el token el servidor cierra con 4401 para que la app renueve sesión.
/// </summary>
public sealed class CentralTiempoReal(
    IOptionsMonitor<JwtBearerOptions> jwtOptions, ILogger<CentralTiempoReal> logger) : INotificadorTiempoReal
{
    public const int CierreTokenInvalido = 4401;
    private const int TamanoMaximoMensaje = 4 * 1024;
    private static readonly TimeSpan PlazoAutenticacion = TimeSpan.FromSeconds(5);
    private static readonly TimeSpan PlazoEnvio = TimeSpan.FromSeconds(2);

    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter() },
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull
    };

    private readonly ConcurrentDictionary<Guid, Cliente> _clientes = new();

    public int Conectados => _clientes.Count;

    private sealed class Cliente(WebSocket socket, int usuarioId, bool esAdmin)
    {
        public WebSocket Socket { get; } = socket;
        public int UsuarioId { get; } = usuarioId;
        public bool EsAdmin { get; } = esAdmin;
        public SemaphoreSlim Envio { get; } = new(1, 1);
    }

    public async Task NotificarAsync(MensajeTiempoReal mensaje, CancellationToken cancellationToken = default)
    {
        if (_clientes.IsEmpty) return;
        byte[] datos;
        try
        {
            datos = JsonSerializer.SerializeToUtf8Bytes(new
            {
                tipo = mensaje.Tipo, datos = mensaje.Datos, servidorUtc = DateTime.UtcNow
            }, Json);
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "No se pudo serializar el mensaje de tiempo real {Tipo}", mensaje.Tipo);
            return;
        }

        var destinos = _clientes.Where(c =>
            mensaje.UsuarioId is null || c.Value.EsAdmin || c.Value.UsuarioId == mensaje.UsuarioId).ToList();
        await Task.WhenAll(destinos.Select(c => EnviarSeguroAsync(c.Key, c.Value, datos, cancellationToken)));
    }

    private async Task EnviarSeguroAsync(Guid id, Cliente cliente, byte[] datos, CancellationToken ct)
    {
        try
        {
            await EnviarAsync(cliente, datos, ct);
        }
        catch (Exception ex)
        {
            // Un cliente lento o caído se descarta; la app reconecta y recarga por REST.
            logger.LogDebug(ex, "Cliente WebSocket {Id} descartado", id);
            _clientes.TryRemove(id, out _);
            cliente.Socket.Abort();
        }
    }

    private static async Task EnviarAsync(Cliente cliente, byte[] datos, CancellationToken ct)
    {
        if (cliente.Socket.State != WebSocketState.Open) throw new WebSocketException("Socket cerrado");
        using var limite = CancellationTokenSource.CreateLinkedTokenSource(ct);
        limite.CancelAfter(PlazoEnvio);
        await cliente.Envio.WaitAsync(limite.Token);
        try
        {
            await cliente.Socket.SendAsync(datos, WebSocketMessageType.Text, true, limite.Token);
        }
        finally { cliente.Envio.Release(); }
    }

    /// <summary>Atiende una conexión /ws hasta que se cierra.</summary>
    public async Task AtenderAsync(HttpContext http)
    {
        if (!http.WebSockets.IsWebSocketRequest)
        {
            http.Response.StatusCode = StatusCodes.Status400BadRequest;
            await http.Response.WriteAsJsonAsync(new { error = "Se esperaba una conexión WebSocket.", codigo = "ws_requerido" });
            return;
        }

        using var socket = await http.WebSockets.AcceptWebSocketAsync();
        var ct = http.RequestAborted;
        var buffer = new byte[TamanoMaximoMensaje];

        // 1) Autenticación con el primer mensaje.
        ClaimsPrincipal? usuario = null;
        DateTime expiraUtc = DateTime.MaxValue;
        // Cancelar un ReceiveAsync aborta el socket (el cliente vería 1006 sin motivo), así que el
        // plazo se controla con WhenAny y se cierra limpiamente con 4401.
        try
        {
            var lectura = RecibirTextoAsync(socket, buffer, ct);
            if (await Task.WhenAny(lectura, Task.Delay(PlazoAutenticacion, ct)) == lectura)
            {
                var texto = await lectura;
                using var doc = texto is null ? null : JsonDocument.Parse(texto);
                if (doc?.RootElement.TryGetProperty("tipo", out var tipo) == true && tipo.GetString() == "auth" &&
                    doc.RootElement.TryGetProperty("token", out var token) && token.GetString() is { Length: > 0 } jwt)
                    (usuario, expiraUtc) = await ValidarTokenAsync(jwt);
            }
            else
            {
                _ = lectura.ContinueWith(t => _ = t.Exception, TaskScheduler.Default);
            }
        }
        catch (Exception ex) when (ex is OperationCanceledException or JsonException or WebSocketException)
        {
            // Sin autenticación válida a tiempo.
        }

        var claimId = usuario?.FindFirstValue(ClaimTypes.NameIdentifier) ?? usuario?.FindFirstValue("nameid");
        if (usuario is null || !int.TryParse(claimId, out var usuarioId))
        {
            await CerrarAsync(socket, (WebSocketCloseStatus)CierreTokenInvalido, "token_invalido");
            return;
        }

        var id = Guid.NewGuid();
        var cliente = new Cliente(socket, usuarioId,
            usuario.IsInRole("Administrador") || usuario.FindFirstValue("role") == "Administrador");
        _clientes[id] = cliente;
        logger.LogInformation("WebSocket conectado usuario={UsuarioId} total={Total}", usuarioId, _clientes.Count);

        // 2) Se cierra solo cuando vence el token.
        using var sesion = CancellationTokenSource.CreateLinkedTokenSource(ct);
        var restante = expiraUtc - DateTime.UtcNow;
        if (restante < TimeSpan.FromDays(1)) sesion.CancelAfter(restante < TimeSpan.Zero ? TimeSpan.Zero : restante);

        try
        {
            await EnviarAsync(cliente, JsonSerializer.SerializeToUtf8Bytes(new
            {
                tipo = "bienvenida",
                datos = new { usuarioId, expiraUtc = expiraUtc == DateTime.MaxValue ? (DateTime?)null : expiraUtc },
                servidorUtc = DateTime.UtcNow
            }, Json), sesion.Token);

            while (socket.State == WebSocketState.Open && !sesion.IsCancellationRequested)
            {
                var texto = await RecibirTextoAsync(socket, buffer, sesion.Token);
                if (texto is null) break; // cierre del cliente
                await ResponderAsync(cliente, texto, sesion.Token);
            }
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            await CerrarAsync(socket, (WebSocketCloseStatus)CierreTokenInvalido, "token_expirado");
        }
        catch (Exception ex) when (ex is OperationCanceledException or WebSocketException)
        {
            // Conexión perdida (red del celular, app en segundo plano...).
        }
        finally
        {
            _clientes.TryRemove(id, out _);
            if (socket.State is WebSocketState.Open or WebSocketState.CloseReceived)
                await CerrarAsync(socket, WebSocketCloseStatus.NormalClosure, "fin");
            logger.LogInformation("WebSocket desconectado usuario={UsuarioId} total={Total}", usuarioId, _clientes.Count);
        }
    }

    private static async Task ResponderAsync(Cliente cliente, string texto, CancellationToken ct)
    {
        JsonElement t = default;
        string? tipo = null;
        try
        {
            using var doc = JsonDocument.Parse(texto);
            tipo = doc.RootElement.TryGetProperty("tipo", out var p) ? p.GetString() : null;
            if (doc.RootElement.TryGetProperty("t", out var marca)) t = marca.Clone();
        }
        catch (JsonException) { }

        object respuesta = tipo == "ping"
            ? new { tipo = "pong", t = t.ValueKind == JsonValueKind.Undefined ? (JsonElement?)null : t, servidorUtc = DateTime.UtcNow }
            : new { tipo = "error", datos = new { error = "Mensaje no reconocido.", codigo = "ws_mensaje_invalido" }, servidorUtc = DateTime.UtcNow };
        await EnviarAsync(cliente, JsonSerializer.SerializeToUtf8Bytes(respuesta, Json), ct);
    }

    /// <summary>Lee un mensaje de texto completo; null si el cliente cerró.</summary>
    private static async Task<string?> RecibirTextoAsync(WebSocket socket, byte[] buffer, CancellationToken ct)
    {
        var total = 0;
        while (true)
        {
            if (total >= buffer.Length) throw new WebSocketException("Mensaje demasiado grande");
            var r = await socket.ReceiveAsync(new ArraySegment<byte>(buffer, total, buffer.Length - total), ct);
            if (r.MessageType == WebSocketMessageType.Close) return null;
            total += r.Count;
            if (r.EndOfMessage) return Encoding.UTF8.GetString(buffer, 0, total);
        }
    }

    private async Task<(ClaimsPrincipal?, DateTime)> ValidarTokenAsync(string jwt)
    {
        var opciones = jwtOptions.Get(JwtBearerDefaults.AuthenticationScheme);
        foreach (var handler in opciones.TokenHandlers)
        {
            var resultado = await handler.ValidateTokenAsync(jwt, opciones.TokenValidationParameters);
            if (!resultado.IsValid) continue;
            var expira = resultado.SecurityToken?.ValidTo is { } v && v > DateTime.MinValue ? v : DateTime.MaxValue;
            return (new ClaimsPrincipal(resultado.ClaimsIdentity), expira);
        }
        return (null, DateTime.MaxValue);
    }

    private static async Task CerrarAsync(WebSocket socket, WebSocketCloseStatus estado, string motivo)
    {
        try
        {
            using var plazo = new CancellationTokenSource(TimeSpan.FromSeconds(2));
            await socket.CloseOutputAsync(estado, motivo, plazo.Token);
        }
        catch { socket.Abort(); }
    }
}
