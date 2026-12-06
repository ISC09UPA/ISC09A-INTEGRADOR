using System.IdentityModel.Tokens.Jwt;
using Microsoft.AspNetCore.Mvc;

namespace AlimentadorInteligente.API.Controllers;

[ApiController]
public abstract class ApiControllerBase : ControllerBase
{
    // Id del usuario autenticado (claim "sub" del JWT)
    protected int UserId => int.Parse(User.FindFirst(JwtRegisteredClaimNames.Sub)?.Value
                                      ?? throw new UnauthorizedAccessException());
}
