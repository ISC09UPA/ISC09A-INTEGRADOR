using System.ComponentModel.DataAnnotations;

namespace InvernaderoInteligente.Application.Validacion;

/// <summary>
/// La fecha no puede estar en el futuro (con unos minutos de margen por relojes desfasados).
/// Una lectura "del futuro" quedaría como la más reciente y apagaría la alerta "Raspberry sin datos".
/// </summary>
[AttributeUsage(AttributeTargets.Property)]
public sealed class NoEnElFuturoAttribute(int minutosDeMargen = 5) : ValidationAttribute
{
    public int MinutosDeMargen { get; } = minutosDeMargen;

    protected override ValidationResult? IsValid(object? value, ValidationContext validationContext)
    {
        if (value is not DateTime fecha)
            return ValidationResult.Success;

        var utc = fecha.Kind == DateTimeKind.Unspecified ? DateTime.SpecifyKind(fecha, DateTimeKind.Utc) : fecha.ToUniversalTime();
        return utc <= DateTime.UtcNow.AddMinutes(MinutosDeMargen)
            ? ValidationResult.Success
            : new ValidationResult($"{validationContext.DisplayName} no puede estar en el futuro.", [validationContext.MemberName!]);
    }
}
