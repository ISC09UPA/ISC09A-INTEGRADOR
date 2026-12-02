using System.Net.Http.Json;
using InvernaderoInteligente.Application.DTOs;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;

namespace InvernaderoInteligente.Tests;

/// <summary>Clientes HTTP con sesión de visitante/operador (registro + verificación) o de admin (admin inicial).</summary>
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

    /// <summary>Usuario nuevo con rol operador (ve y controla el invernadero), sobre el cliente que se pase.</summary>
    public static async Task<HttpClient> OperadorAsync(ApiPruebas api, HttpClient? cliente = null)
    {
        cliente ??= api.CreateClient();
        await Sesiones.Iniciar(api, cliente, "operador");
        return cliente;
    }

    /// <summary>Usuario nuevo tal como lo deja el registro público: visitante (solo ve).</summary>
    public static async Task<HttpClient> VisitanteAsync(ApiPruebas api, HttpClient? cliente = null)
    {
        cliente ??= api.CreateClient();
        await Sesiones.Iniciar(api, cliente, "visitante");
        return cliente;
    }
}
