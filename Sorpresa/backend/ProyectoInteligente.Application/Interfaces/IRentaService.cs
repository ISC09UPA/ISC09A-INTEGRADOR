using LockerSmart.Domain.Entities;
using LockerSmart.Domain.Enums;

namespace LockerSmart.Application.Interfaces;

public enum ErrorRenta { Ninguno, NoEncontrada, Prohibida, Conflicto, Invalida }

/// <summary>Resultado de una operación sobre una renta existente.</summary>
public sealed record ResultadoRenta(Renta? Renta, ErrorRenta Error = ErrorRenta.Ninguno, string? Mensaje = null)
{
    public static ResultadoRenta Ok(Renta renta) => new(renta);
    public static ResultadoRenta Falla(ErrorRenta error, string mensaje) => new(null, error, mensaje);
}

public sealed record PaginaRentas(List<Renta> Rentas, int Total);

public interface IRentaService
{
    Task<Renta?> CrearAsync(
        int usuarioId,
        double pesoDeclaradoKg,
        int duracionHoras,
        string? claveIdempotencia = null);

    Task<Renta?> ObtenerAsync(int id);

    /// <summary>Renta ya creada por el usuario con esa Idempotency-Key (o null).</summary>
    Task<Renta?> ObtenerPorClaveAsync(int usuarioId, string claveIdempotencia);

    Task<List<Renta>> ListarPorUsuarioAsync(int usuarioId);

    Task<List<Renta>> ListarActivasAsync();

    /// <summary>Listado paginado; <paramref name="usuarioId"/> null = todas (admin).</summary>
    Task<PaginaRentas> ListarAsync(int? usuarioId, RentaEstado? estado, bool soloVigentes, int pagina, int tamano);

    Task<int> ActualizarVencidasAsync();

    /// <summary>Cancela una renta activa que nunca abrió el locker; lo libera.</summary>
    Task<ResultadoRenta> CancelarAsync(int rentaId, int usuarioId, bool esAdmin);

    /// <summary>Agrega horas (activa o excedida). Si el nuevo fin es futuro, vuelve a Activa.</summary>
    Task<ResultadoRenta> ExtenderAsync(int rentaId, int usuarioId, bool esAdmin, int horas);

    /// <summary>El administrador finaliza una renta (p. ej. excedida) tras revisar el locker.</summary>
    Task<ResultadoRenta> FinalizarPorAdministradorAsync(int rentaId, string? nota);
}
