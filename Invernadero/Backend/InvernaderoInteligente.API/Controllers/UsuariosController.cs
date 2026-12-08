using InvernaderoInteligente.API.Seguridad;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace InvernaderoInteligente.API.Controllers;

/// <summary>Gestión de usuarios: solo admin.</summary>
[ApiController]
[Route("api/[controller]")]
[Authorize(Policy = Politicas.Admin)]
public class UsuariosController(IUsuarioService usuarios) : ControllerBase
{
    private int IdSolicitante => int.Parse(User.FindFirst("sub")!.Value);

    [HttpGet]
    public async Task<ActionResult<IEnumerable<UsuarioDto>>> Get(CancellationToken ct) =>
        Ok(await usuarios.ListarAsync(ct));

    [HttpGet("{id:int}")]
    public async Task<ActionResult<UsuarioDto>> GetPorId(int id, CancellationToken ct) =>
        await usuarios.ObtenerAsync(id, ct) is { } u ? Ok(u) : NotFound();

    [HttpPost]
    [ProducesResponseType(typeof(UsuarioDto), StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<UsuarioDto>> Post(CrearUsuarioDto dto, CancellationToken ct)
    {
        var creado = await usuarios.CrearAsync(dto, ct);
        return CreatedAtAction(nameof(GetPorId), new { id = creado.Id }, creado);
    }

    [HttpPut("{id:int}")]
    public async Task<ActionResult<UsuarioDto>> Put(int id, ActualizarUsuarioDto dto, CancellationToken ct) =>
        await usuarios.ActualizarAsync(id, dto, IdSolicitante, ct) is { } u ? Ok(u) : NotFound();

    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Delete(int id, CancellationToken ct) =>
        await usuarios.EliminarAsync(id, IdSolicitante, ct) ? NoContent() : NotFound();
}
