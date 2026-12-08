namespace InvernaderoInteligente.API.Middleware;

/// <summary>
/// Cabeceras de seguridad en todas las respuestas. La API solo da JSON, PNG (teselas) y CSV: nada debe
/// mostrarse dentro de un iframe ni interpretarse con otro tipo. Fuera de desarrollo también HSTS
/// (App Service ya tiene "HTTPS Only": todo el tráfico de los clientes llega por HTTPS).
/// </summary>
public sealed class CabecerasSeguridad(RequestDelegate next, IWebHostEnvironment entorno)
{
    public const string Hsts = "max-age=31536000; includeSubDomains";

    public Task InvokeAsync(HttpContext http)
    {
        http.Response.OnStarting(() =>
        {
            var h = http.Response.Headers;
            h.XContentTypeOptions = "nosniff";
            h.XFrameOptions = "DENY";
            h["Referrer-Policy"] = "no-referrer";
            h["Cross-Origin-Resource-Policy"] = "same-site";
            if (!entorno.IsDevelopment())
            {
                h.StrictTransportSecurity = Hsts;
                // En producción no hay páginas (OpenAPI/Swagger solo existen en desarrollo)
                h.ContentSecurityPolicy = "default-src 'none'; frame-ancestors 'none'";
            }
            h.Remove("X-Powered-By");
            return Task.CompletedTask;
        });
        return next(http);
    }
}
