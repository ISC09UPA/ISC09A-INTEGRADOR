using System.Net;
using InvernaderoInteligente.Domain.Entities;

namespace InvernaderoInteligente.Infrastructure.Services;

/// <summary>Un correo listo para mandar: siempre con asunto, texto plano y HTML.</summary>
public sealed record CorreoArmado(string Asunto, string Texto, string Html);

/// <summary>
/// Todos los correos de RiegoSmart IA: asunto claro, texto plano + HTML (lo que escribe un usuario va escapado) y un
/// pie que dice por qué le llega y cómo desactivar las alertas en Perfil.
/// </summary>
public static class PlantillasCorreo
{
    public const string Marca = "RiegoSmart IA";

    /// <summary>Cómo se apagan las alertas por correo (mismo texto que el interruptor de la app).</summary>
    public const string ComoDesactivar =
        "Para dejar de recibir alertas por correo, abre la app " + Marca + " → Opciones (engrane) → Mi perfil → " +
        "apaga «Recibir alertas por correo».";

    public const string PorQueAlerta =
        "Te llega este correo porque tu cuenta de " + Marca + " tiene activado «Recibir alertas por correo» " +
        "(o porque el administrador agregó tu dirección a los avisos del invernadero).";

    public const string PorQueCodigo =
        "Te llega este correo porque se pidió un código para esta dirección en " + Marca + ". " +
        "Los códigos se mandan siempre que alguien los pide, aunque tengas las alertas apagadas.";

    public static CorreoArmado Alerta(Alerta alerta)
    {
        var (etiqueta, color) = alerta.Nivel switch
        {
            "critica" => ("Alerta crítica", "#b3261e"),
            "advertencia" => ("Advertencia", "#c77700"),
            _ => ("Aviso", "#2e7d32")
        };
        var fecha = alerta.FechaHora.ToString("dd/MM/yyyy HH:mm") + " UTC";
        var titulo = UnaLinea(alerta.Titulo);

        var texto = $"""
            {etiqueta}: {titulo}

            {alerta.Mensaje}

            {fecha} · Invernadero inteligente
            """;
        var html = $"""
            <h2 style="color:{color};margin:0 0 4px;font-size:20px">{Html(titulo)}</h2>
            <p style="margin:0 0 12px;font-size:12px;font-weight:bold;color:{color};text-transform:uppercase">{etiqueta}</p>
            <p style="font-size:15px;color:#222;margin:0 0 12px">{Html(alerta.Mensaje)}</p>
            <p style="font-size:12px;color:#666;margin:0">{fecha} · Invernadero inteligente</p>
            """;
        return Armar($"{Marca} · {etiqueta}: {titulo}", texto, html, PorQueAlerta);
    }

    public static CorreoArmado CodigoVerificacion(string nombre, string codigo, int minutos) =>
        Codigo(nombre, codigo, minutos,
            asunto: $"{Marca}: tu código de verificación es {codigo}",
            titulo: "Verifica tu correo",
            para: "activar tu cuenta de " + Marca,
            aviso: "Si no creaste una cuenta, ignora este correo.");

    public static CorreoArmado CodigoRecuperacion(string nombre, string codigo, int minutos) =>
        Codigo(nombre, codigo, minutos,
            asunto: $"{Marca}: código para restablecer tu contraseña ({codigo})",
            titulo: "Restablece tu contraseña",
            para: "poner una contraseña nueva en " + Marca,
            aviso: "Si no lo pediste, ignora este correo: tu contraseña no cambia.");

    private static CorreoArmado Codigo(string nombre, string codigo, int minutos, string asunto, string titulo, string para, string aviso)
    {
        var saludo = UnaLinea(nombre);
        var texto = $"""
            {titulo}

            Hola {saludo}, este es tu código para {para}:

                {codigo}

            Vence en {minutos} minutos. {aviso}
            """;
        var html = $"""
            <h2 style="color:#2e7d32;margin:0 0 8px;font-size:20px">{titulo}</h2>
            <p style="font-size:15px;color:#222">Hola {Html(saludo)}, este es tu código para {Html(para)}:</p>
            <p style="font-size:32px;font-weight:bold;letter-spacing:8px;color:#1b5e20;margin:16px 0">{Html(codigo)}</p>
            <p style="font-size:13px;color:#555">Vence en {minutos} minutos. {Html(aviso)}</p>
            """;
        return Armar(asunto, texto, html, PorQueCodigo);
    }

    /// <summary>Marca arriba y el pie (por qué le llega + cómo desactivar las alertas) en las dos versiones.</summary>
    private static CorreoArmado Armar(string asunto, string texto, string cuerpoHtml, string porQue)
    {
        var textoCompleto = $"""
            {Marca}

            {texto}

            --
            {porQue}
            {ComoDesactivar}
            """;
        var html = $"""
            <!DOCTYPE html>
            <html lang="es">
            <body style="margin:0;padding:16px;background:#f4f7f2">
              <div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;background:#ffffff;border-radius:12px;padding:20px">
                <p style="margin:0 0 16px;font-size:14px;font-weight:bold;color:#1b5e20">{Marca}</p>
                {cuerpoHtml}
                <hr style="border:none;border-top:1px solid #e0e0e0;margin:20px 0 12px">
                <p style="font-size:11px;color:#777;margin:0 0 4px">{Html(porQue)}</p>
                <p style="font-size:11px;color:#777;margin:0">{Html(ComoDesactivar)}</p>
              </div>
            </body>
            </html>
            """;
        return new CorreoArmado(UnaLinea(asunto), textoCompleto.Replace("\r\n", "\n"), html);
    }

    private static string Html(string valor) => WebUtility.HtmlEncode(valor);

    /// <summary>Sin saltos de línea (un asunto con salto se rompería o podría inyectar encabezados).</summary>
    private static string UnaLinea(string valor) =>
        string.Join(' ', valor.Split(['\r', '\n'], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries));
}
