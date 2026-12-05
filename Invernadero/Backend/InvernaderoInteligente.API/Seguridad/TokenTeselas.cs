using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using InvernaderoInteligente.API.Servicios;
using Microsoft.IdentityModel.Tokens;

namespace InvernaderoInteligente.API.Seguridad;

/// <summary>
/// Token corto solo para las teselas del mapa de viveros: es lo único que va dentro del WebView (nunca el token
/// de sesión). Se firma con una llave derivada de Auth__JwtKey, con otra audiencia y el claim alcance=teselas:
/// no sirve en ningún otro endpoint y el endpoint de teselas no acepta el token de sesión.
/// </summary>
public sealed class TokenTeselas(AuthOpciones auth, TimeProvider tiempo)
{
    public const string Esquema = "Teselas";
    public const string Audiencia = "riegosmart-teselas";
    public const string ClaimAlcance = "alcance";
    public const string Alcance = "teselas";
    public static readonly TimeSpan Duracion = TimeSpan.FromMinutes(10);

    /// <summary>Llave propia (HMAC de la llave de sesión): un token de teselas nunca valida como sesión ni al revés.</summary>
    public static byte[] Llave(byte[] llaveSesion) =>
        HMACSHA256.HashData(llaveSesion, Encoding.UTF8.GetBytes("riegosmart-teselas-v1"));

    public static TokenValidationParameters Validacion(byte[] llaveSesion) => new()
    {
        ValidIssuer = AuthOpciones.Emisor,
        ValidAudience = Audiencia,
        IssuerSigningKey = new SymmetricSecurityKey(Llave(llaveSesion)),
        ClockSkew = TimeSpan.FromSeconds(30)
    };

    public (string Token, DateTime ExpiraEn) Generar(string? usuarioId)
    {
        var ahora = tiempo.GetUtcNow().UtcDateTime;
        var expira = ahora + Duracion;
        var token = new JwtSecurityToken(
            issuer: AuthOpciones.Emisor,
            audience: Audiencia,
            claims:
            [
                new Claim(JwtRegisteredClaimNames.Sub, usuarioId ?? ""),
                new Claim(ClaimAlcance, Alcance)
            ],
            notBefore: ahora,
            expires: expira,
            signingCredentials: new SigningCredentials(new SymmetricSecurityKey(Llave(auth.Llave)), SecurityAlgorithms.HmacSha256));
        return (new JwtSecurityTokenHandler().WriteToken(token), expira);
    }
}
