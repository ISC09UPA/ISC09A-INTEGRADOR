namespace InvernaderoInteligente.Domain.Entities;

/// <summary>El usuario marcó la alerta como leída (cada usuario tiene las suyas).</summary>
public class AlertaLeida
{
    public int UsuarioId { get; set; }
    public int AlertaId { get; set; }
    public DateTime LeidaEn { get; set; }
}
