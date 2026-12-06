using System.Globalization;
using System.Security.Claims;
using System.Text.Json;
using InvernaderoInteligente.API.Seguridad;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Exceptions;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Domain.Entities;
using Microsoft.AspNetCore.Authorization;

namespace InvernaderoInteligente.API.Servicios;

/// <summary>App setting Comandos__MaxRiegosManualesPorHora (6 por defecto; cuenta botón y voz de todos los usuarios).</summary>
public sealed class ComandosOpciones
{
    public int MaxRiegosManualesPorHora { get; set; } = 6;
}

/// <summary>
/// Único camino para mandar un comando a la Raspberry (botón y voz): revisa el permiso del rol, el paro de
/// emergencia y los límites (riegos manuales por hora, 1 foto por minuto), lo manda y lo deja en la bitácora
/// (también si se rechazó).
/// </summary>
public sealed class EjecutorComandos(
    IComandosDispositivo comandos,
    IAuthorizationService autorizacion,
    IBitacoraComandos bitacora,
    ComandosOpciones opciones,
    TimeProvider tiempo,
    ILogger<EjecutorComandos> logger)
{
    public const string MensajeParo = "Detenido por paro de emergencia; un administrador debe reanudar";
    public const string MensajeVisitante =
        "Tu cuenta es de visitante: puedes ver el invernadero pero no controlarlo. Pide a un administrador que te dé permisos.";

    /// <summary>Lo que un no-admin no puede hacer mientras hay un paro (detener y otro paro sí).</summary>
    private static readonly HashSet<string> BloqueadasPorParo = new(StringComparer.Ordinal) { "regar", "ventilador", "lampara" };

    /// <summary>El límite se revisa y se cuenta de uno en uno (si no, dos "regar" al mismo tiempo pasarían).</summary>
    private static readonly SemaphoreSlim CandadoRiego = new(1, 1);

    /// <summary>tomar_foto: máximo una por minuto (botón y voz de todos los usuarios; la webcam es una sola).</summary>
    public static readonly TimeSpan EsperaEntreFotos = TimeSpan.FromMinutes(1);
    private static readonly SemaphoreSlim CandadoFoto = new(1, 1);

    private DateTime Ahora => tiempo.GetUtcNow().UtcDateTime;

    public async Task<ResultadoComandoDto> EjecutarAsync(
        ComandoDto comando, ClaimsPrincipal usuario, string origen, CancellationToken ct = default)
    {
        // "estado" solo lee y la app lo pide cada pocos segundos: no va a la bitácora
        var registrar = !Politicas.ComandosDeLectura.Contains(comando.Accion);

        if (!(await autorizacion.AuthorizeAsync(usuario, comando, Politicas.EnviarComando)).Succeeded)
        {
            var mensaje = MensajeSinPermiso(comando, usuario);
            await RegistrarAsync(comando, usuario, origen, ResultadosComando.SinPermiso, StatusCodes.Status403Forbidden, mensaje);
            throw new ComandoSinPermisoException(mensaje);
        }

        if (!usuario.IsInRole(Roles.Admin) && BloqueadasPorParo.Contains(comando.Accion) &&
            await bitacora.ParoActivoAsync(ct))
        {
            await RegistrarAsync(comando, usuario, origen, ResultadosComando.Paro, StatusCodes.Status409Conflict, MensajeParo);
            throw new ParoEmergenciaActivoException(MensajeParo);
        }

        if (comando.Accion == "tomar_foto")
            return await TomarFotoAsync(comando, usuario, origen, ct);
        if (comando.Accion != "regar")
            return await MandarAsync(comando, usuario, origen, registrar, ct);

        await CandadoRiego.WaitAsync(ct);
        try
        {
            var maximo = Math.Max(1, opciones.MaxRiegosManualesPorHora);
            var riegos = await bitacora.RiegosManualesDesdeAsync(Ahora - TimeSpan.FromHours(1), ct);
            if (riegos.Count >= maximo)
            {
                // Se libera un lugar cuando el riego más viejo de la ventana cumple una hora
                var libre = riegos[riegos.Count - maximo] + TimeSpan.FromHours(1);
                var segundos = Math.Max(1, (int)Math.Ceiling((libre - Ahora).TotalSeconds));
                var minutos = (int)Math.Ceiling(segundos / 60.0);
                var mensaje = $"Ya se hicieron {maximo} riegos manuales en la última hora (el máximo). " +
                              $"Podrás regar de nuevo en {minutos} min. El riego automático sigue funcionando.";
                await RegistrarAsync(comando, usuario, origen, ResultadosComando.Limite, StatusCodes.Status429TooManyRequests, mensaje);
                throw new LimiteRiegosException(mensaje, segundos);
            }
            return await MandarAsync(comando, usuario, origen, registrar, ct);
        }
        finally
        {
            CandadoRiego.Release();
        }
    }

    private async Task<ResultadoComandoDto> TomarFotoAsync(
        ComandoDto comando, ClaimsPrincipal usuario, string origen, CancellationToken ct)
    {
        await CandadoFoto.WaitAsync(ct);
        try
        {
            if (await bitacora.UltimoOkDesdeAsync("tomar_foto", Ahora - EsperaEntreFotos, ct) is { } ultima)
            {
                var segundos = Math.Max(1, (int)Math.Ceiling((ultima + EsperaEntreFotos - Ahora).TotalSeconds));
                var mensaje = $"Ya se tomó una foto hace menos de un minuto. Podrás tomar otra en {segundos} s.";
                await RegistrarAsync(comando, usuario, origen, ResultadosComando.Limite, StatusCodes.Status429TooManyRequests, mensaje);
                throw new LimiteFotosException(mensaje, segundos);
            }
            return await MandarAsync(comando, usuario, origen, registrar: true, ct);
        }
        finally
        {
            CandadoFoto.Release();
        }
    }

    private async Task<ResultadoComandoDto> MandarAsync(
        ComandoDto comando, ClaimsPrincipal usuario, string origen, bool registrar, CancellationToken ct)
    {
        ResultadoComandoDto resultado;
        try
        {
            resultado = await comandos.EnviarAsync(comando, ct);
        }
        catch (DispositivoNoDisponibleException ex)
        {
            if (registrar)
                await RegistrarAsync(comando, usuario, origen, ResultadosComando.NoDisponible, StatusCodes.Status503ServiceUnavailable, ex.Message);
            throw;
        }

        if (registrar)
        {
            var ok = resultado.Status is >= 200 and < 300 && !RespondioError(resultado.Respuesta);
            await RegistrarAsync(comando, usuario, origen, ok ? ResultadosComando.Ok : ResultadosComando.RechazadoRaspberry,
                resultado.Status, Mensaje(resultado.Respuesta));
        }
        return resultado;
    }

    /// <summary>La bitácora nunca debe impedir el comando: si falla la base, solo se avisa en el log.</summary>
    private async Task RegistrarAsync(
        ComandoDto comando, ClaimsPrincipal usuario, string origen, string resultado, int? status, string? mensaje)
    {
        if (Politicas.ComandosDeLectura.Contains(comando.Accion))
            return;
        try
        {
            await bitacora.RegistrarAsync(new BitacoraComando
            {
                FechaHora = Ahora,
                UsuarioId = int.TryParse(usuario.FindFirst("sub")?.Value, out var id) ? id : null,
                Usuario = usuario.FindFirst("name")?.Value,
                Rol = usuario.FindFirst("role")?.Value,
                Accion = comando.Accion,
                Parametros = Parametros(comando),
                Origen = origen,
                Resultado = resultado,
                Status = status,
                Mensaje = mensaje
            }, CancellationToken.None);
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "No se pudo guardar el comando {Accion} en la bitácora", comando.Accion);
        }
    }

    /// <summary>"clave=valor" en orden fijo; modo_auto activo=true queda igual a BitacoraComandosService.ParametrosReanudar.</summary>
    public static string? Parametros(ComandoDto c)
    {
        var partes = new List<string>();
        if (c.Accion is "ventilador" or "lampara")
            partes.Add($"encender={(c.Encender is null ? "auto" : c.Encender.Value ? "true" : "false")}");
        if (c.Activo is { } activo)
            partes.Add($"activo={(activo ? "true" : "false")}");
        if (c.HumedadMinima is { } minima)
            partes.Add($"humedadMinima={minima.ToString(CultureInfo.InvariantCulture)}");
        if (c.EncenderC is { } encenderC)
            partes.Add($"encenderC={encenderC.ToString(CultureInfo.InvariantCulture)}");
        if (c.ApagarC is { } apagarC)
            partes.Add($"apagarC={apagarC.ToString(CultureInfo.InvariantCulture)}");
        if (c.EncenderLux is { } encenderLux)
            partes.Add($"encenderLux={encenderLux.ToString(CultureInfo.InvariantCulture)}");
        if (c.ApagarLux is { } apagarLux)
            partes.Add($"apagarLux={apagarLux.ToString(CultureInfo.InvariantCulture)}");
        return partes.Count == 0 ? null : string.Join(", ", partes);
    }

    private static string MensajeSinPermiso(ComandoDto comando, ClaimsPrincipal usuario)
    {
        if (!usuario.IsInRole(Roles.Operador) && !usuario.IsInRole(Roles.Admin))
            return MensajeVisitante;
        var que = comando.Accion switch
        {
            "umbral" => "cambiar el umbral de humedad",
            "ventilador_umbral" => "cambiar las temperaturas del ventilador",
            "lampara_umbral" => "cambiar la luz de la lámpara",
            "modo_auto" when comando.Activo == false => "pausar el riego automático",
            "modo_auto" => "activar o reanudar el riego automático",
            _ => "cambiar los ajustes del riego"
        };
        return $"No tienes permiso: solo un administrador puede {que}.";
    }

    private static bool RespondioError(JsonElement? respuesta) =>
        respuesta is { ValueKind: JsonValueKind.Object } r && r.TryGetProperty("ok", out var ok) &&
        ok.ValueKind == JsonValueKind.False;

    private static string? Mensaje(JsonElement? respuesta) =>
        respuesta is { ValueKind: JsonValueKind.Object } r && r.TryGetProperty("mensaje", out var m) &&
        m.ValueKind == JsonValueKind.String
            ? m.GetString()
            : null;
}
