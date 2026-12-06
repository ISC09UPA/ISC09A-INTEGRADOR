using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using AlimentadorInteligente.Application.Interfaces;
using AlimentadorInteligente.Domain.DTOs;

namespace AlimentadorInteligente.API.Controllers;

[Authorize]
[Route("api/pets")]
public class PetsController(IPetService pets) : ApiControllerBase
{
    // GET api/pets
    [HttpGet]
    public async Task<IActionResult> GetAll() => Ok(await pets.GetAllAsync(UserId));

    // POST api/pets  (formulario: insertar)
    [HttpPost]
    public async Task<IActionResult> Create([FromBody] PetRequestDto request)
        => StatusCode(StatusCodes.Status201Created, await pets.CreateAsync(UserId, request));

    // PUT api/pets/5  (formulario: actualizar)
    [HttpPut("{id:int}")]
    public async Task<IActionResult> Update(int id, [FromBody] PetRequestDto request)
        => Ok(await pets.UpdateAsync(UserId, id, request));

    // DELETE api/pets/5  (botón eliminar)
    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Delete(int id)
    {
        await pets.DeleteAsync(UserId, id);
        return Ok(new { ok = true });
    }
}
