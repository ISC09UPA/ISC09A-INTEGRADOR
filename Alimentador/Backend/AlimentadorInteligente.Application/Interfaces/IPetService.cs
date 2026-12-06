using AlimentadorInteligente.Domain.DTOs;

namespace AlimentadorInteligente.Application.Interfaces;

public interface IPetService
{
    Task<IReadOnlyList<PetDto>> GetAllAsync(int userId);
    Task<PetDto> CreateAsync(int userId, PetRequestDto request);
    Task<PetDto> UpdateAsync(int userId, int petId, PetRequestDto request);
    Task DeleteAsync(int userId, int petId);
}
