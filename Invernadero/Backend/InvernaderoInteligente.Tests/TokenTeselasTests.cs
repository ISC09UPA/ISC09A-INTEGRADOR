using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Net.Http.Json;
using InvernaderoInteligente.API.Seguridad;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;

namespace InvernaderoInteligente.Tests;

/// <summary>El token corto de teselas solo sirve para las teselas, y las teselas solo lo aceptan a él.</summary>
public sealed class TokenTeselasTests : IDisposable
{
    private static readonly byte[] Png = [0x89, 0x50, 0x4E, 0x47];
    private const string Tesela = "/api/Viveros/teselas/3/2/1.png";

    private sealed class ViverosFalso : IViverosService
    {
        public bool Configurado => true;
        public Task<ViverosCercanosDto> BuscarAsync(double lat, double lon, double radioKm, string? especie, CancellationToken ct = default) =>
            Task.FromResult(new ViverosCercanosDto());
        public Task<byte[]> ObtenerTeselaAsync(int z, int x, int y, CancellationToken ct = default) => Task.FromResult(Png);
    }

    private readonly ApiPruebas _api = new();
    private readonly Microsoft.AspNetCore.Mvc.Testing.WebApplicationFactory<Program> _fabrica;
    private readonly HttpClient _cliente;

    public TokenTeselasTests()
    {
        _fabrica = _api.WithWebHostBuilder(b => b.ConfigureTestServices(s =>
            s.AddSingleton<IViverosService>(new ViverosFalso())));
        _cliente = _fabrica.CreateClient();
    }

    public void Dispose() => _api.Dispose();

    private async Task<string> SesionYTokenTeselas()
    {
        await Sesiones.Iniciar(_api, _cliente, "visitante");
        var resp = await _cliente.GetAsync("/api/Viveros/teselas/token");
        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        Assert.Equal("no-store", resp.Headers.CacheControl?.ToString());
        return (await resp.Content.ReadFromJsonAsync<TokenRespuesta>())!.Token;
    }

    private sealed record TokenRespuesta(string Token, DateTime ExpiraEn);

    private async Task<HttpResponseMessage> Get(string ruta, string? token)
    {
        using var peticion = new HttpRequestMessage(HttpMethod.Get, ruta);
        if (token is not null)
            peticion.Headers.Authorization = new("Bearer", token);
        // Sin el token de sesión del cliente: solo el que se pasa aquí
        return await _fabrica.CreateClient().SendAsync(peticion);
    }

    [Fact]
    public async Task PedirElToken_RequiereSesion()
    {
        Assert.Equal(HttpStatusCode.Unauthorized, (await _api.CreateClient().GetAsync("/api/Viveros/teselas/token")).StatusCode);
    }

    [Fact]
    public async Task Token_Dura10Minutos_ConAlcanceTeselas_YSinRol()
    {
        await Sesiones.Iniciar(_api, _cliente, "admin");
        var respuesta = (await _cliente.GetFromJsonAsync<TokenRespuesta>("/api/Viveros/teselas/token"))!;
        var jwt = new JwtSecurityTokenHandler().ReadJwtToken(respuesta.Token);

        Assert.Equal(TokenTeselas.Audiencia, Assert.Single(jwt.Audiences));
        Assert.Equal("teselas", jwt.Claims.Single(c => c.Type == "alcance").Value);
        Assert.DoesNotContain(jwt.Claims, c => c.Type is "role" or "email" or "name");
        Assert.InRange((jwt.ValidTo - jwt.ValidFrom).TotalMinutes, 9.99, 10.01);
    }

    [Fact]
    public async Task ConTokenDeTeselas_LaTeselaResponde()
    {
        var token = await SesionYTokenTeselas();

        var resp = await Get(Tesela, token);

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        Assert.Equal("image/png", resp.Content.Headers.ContentType?.MediaType);
        Assert.Equal(Png, await resp.Content.ReadAsByteArrayAsync());
    }

    [Fact]
    public async Task TokenDeSesion_NoSirveParaTeselas()
    {
        await Sesiones.Iniciar(_api, _cliente, "admin");
        var sesion = _cliente.DefaultRequestHeaders.Authorization!.Parameter;

        Assert.Equal(HttpStatusCode.Unauthorized, (await Get(Tesela, sesion)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Get(Tesela, null)).StatusCode);
    }

    [Theory]
    [InlineData("/api/Lecturas")]
    [InlineData("/api/Viveros?lat=21.88&lon=-102.29")]
    [InlineData("/api/Viveros/teselas/token")]
    [InlineData("/api/Alertas")]
    public async Task TokenDeTeselas_NoSirveEnOtrosEndpoints(string ruta)
    {
        var token = await SesionYTokenTeselas();

        Assert.Equal(HttpStatusCode.Unauthorized, (await Get(ruta, token)).StatusCode);
    }

    [Fact]
    public async Task TokenDeTeselasVencido_401()
    {
        await Sesiones.Iniciar(_api, _cliente, "visitante");
        // Se emite "hace 11 minutos": venció hace 1 (más que los 30 s de tolerancia)
        _api.Tiempo.Adelantar(TimeSpan.FromMinutes(-11));
        var token = (await _cliente.GetFromJsonAsync<TokenRespuesta>("/api/Viveros/teselas/token"))!.Token;
        _api.Tiempo.Adelantar(TimeSpan.FromMinutes(11));

        Assert.Equal(HttpStatusCode.Unauthorized, (await Get(Tesela, token)).StatusCode);
    }

    [Fact]
    public async Task TokenFirmadoConLaLlaveDeSesion_ConAlcance_NoSirve()
    {
        // Alguien arma un token con alcance=teselas pero firmado como sesión: se rechaza por llave y audiencia
        var auth = _api.Services.GetRequiredService<API.Servicios.AuthOpciones>();
        var falso = new JwtSecurityTokenHandler().WriteToken(new JwtSecurityToken(
            issuer: API.Servicios.AuthOpciones.Emisor, audience: TokenTeselas.Audiencia,
            claims: [new System.Security.Claims.Claim("alcance", "teselas")],
            expires: DateTime.UtcNow.AddMinutes(5),
            signingCredentials: new Microsoft.IdentityModel.Tokens.SigningCredentials(
                new Microsoft.IdentityModel.Tokens.SymmetricSecurityKey(auth.Llave),
                Microsoft.IdentityModel.Tokens.SecurityAlgorithms.HmacSha256)));

        Assert.Equal(HttpStatusCode.Unauthorized, (await Get(Tesela, falso)).StatusCode);
    }
}
