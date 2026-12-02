using System.Net.Http.Json;
using InvernaderoInteligente.Application.DTOs;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;

namespace InvernaderoInteligente.Tests;

/// <summary>Clientes HTTP con sesión de operador (registro + verificación) o de admin (admin inicial).</summary>
public static class SesionesPruebas
{
    public const string CorreoAdmin = "admin@riegosmart.app";
    public const string PasswordAdmin = "admin-de-pruebas-123";

    /// <summary>La misma API con el admin inicial configurado (se crea al arrancar).</summary>
    public static WebApplicationFactory<Program> ConAdmin(WebApplicationFactory<Program> api) =>
        api.WithWebHostBuilder(b => b.UseSetting("Auth:AdminPassword", PasswordAdmin));

    public static async Task<HttpClient> AdminAsync(WebApplicationFactory<Program> fabricaConAdmin)
    {
        var cliente = fabricaConAdmin.CreateClient();
        var resp = await cliente.PostAsJsonAsync("/api/Auth/login", new { email = CorreoAdmin, password = PasswordAdmin });
        resp.EnsureSuccessStatusCode();
        var sesion = await resp.Content.ReadFromJsonAsync<LoginRespuestaDto>();
        cliente.DefaultRequestHeaders.Authorization = new("Bearer", sesion!.Token);
        return cliente;
    }

    /// <summary>Usuario nuevo (rol operador) con su token, sobre el cliente que se pase.</summary>
    public static async Task<HttpClient> OperadorAsync(ApiPruebas api, HttpClient? cliente = null)
    {
        cliente ??= api.CreateClient();
        var correo = $"oper-{Guid.NewGuid():N}@x.com";
        (await cliente.PostAsJsonAsync("/api/Auth/registro", new { nombre = "Oper", email = correo, password = "secreta123" }))
            .EnsureSuccessStatusCode();
        var sesion = await (await cliente.PostAsJsonAsync("/api/Auth/verificar",
            new { email = correo, codigo = api.Correo.Codigos[correo] })).Content.ReadFromJsonAsync<LoginRespuestaDto>();
        cliente.DefaultRequestHeaders.Authorization = new("Bearer", sesion!.Token);
        return cliente;
    }
}
