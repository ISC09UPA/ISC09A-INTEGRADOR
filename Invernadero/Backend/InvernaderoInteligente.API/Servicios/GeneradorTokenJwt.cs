using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using Microsoft.IdentityModel.Tokens;

namespace InvernaderoInteligente.API.Servicios;

/// <summary>
/// App settings: Auth__JwtKey (aleatoria, ≥ 32 bytes), Auth__AdminPassword (admin inicial) y opcionales
/// Auth__AdminEmail, Auth__AdminNombre, Auth__HorasToken.
/// </summary>
public sealed class AuthOpciones
{
    public const string Emisor = "invernadero-api";
    public const string Audiencia = "riegosmart-app";

    public string? JwtKey { get; set; }
    public string? AdminPassword { get; set; }
    public string AdminEmail { get; set; } = "admin@riegosmart.app";
    public string AdminNombre { get; set; } = "Administrador";
    public int HorasToken { get; set; } = 12;

    /// <summary>Cada cuánto se vuelve a revisar en la base que la sesión siga válida (ValidadorSesion).</summary>
    public int SegundosCacheSesion { get; set; } = 60;

    /// <summary>Llave efectiva (la de Auth__JwtKey o una temporal si falta).</summary>
    public byte[] Llave { get; set; } = [];
}

public sealed class GeneradorTokenJwt(AuthOpciones opciones) : IGeneradorToken
{
    public LoginRespuestaDto Generar(UsuarioDto usuario)
    {
        var expira = DateTime.UtcNow.AddHours(opciones.HorasToken);
        var token = new JwtSecurityToken(
            issuer: AuthOpciones.Emisor,
            audience: AuthOpciones.Audiencia,
            claims:
            [
                new Claim(JwtRegisteredClaimNames.Sub, usuario.Id.ToString()),
                new Claim(JwtRegisteredClaimNames.Email, usuario.Email),
                new Claim("name", usuario.Nombre),
                new Claim("role", usuario.Rol),
                new Claim("sello", usuario.SelloSeguridad)
            ],
            notBefore: DateTime.UtcNow,
            expires: expira,
            signingCredentials: new SigningCredentials(new SymmetricSecurityKey(opciones.Llave), SecurityAlgorithms.HmacSha256));

        return new LoginRespuestaDto
        {
            Token = new JwtSecurityTokenHandler().WriteToken(token),
            ExpiraEn = expira,
            Usuario = usuario
        };
    }
}
