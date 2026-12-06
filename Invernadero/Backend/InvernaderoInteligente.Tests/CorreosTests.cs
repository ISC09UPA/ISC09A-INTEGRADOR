using InvernaderoInteligente.Domain.Entities;
using InvernaderoInteligente.Infrastructure.Configuracion;
using InvernaderoInteligente.Infrastructure.Services;

namespace InvernaderoInteligente.Tests;

/// <summary>Todos los correos: asunto claro, texto plano + HTML y un pie con el porqué y cómo desactivar las alertas.</summary>
public class CorreosTests
{
    private static readonly Alerta Critica = new()
    {
        Titulo = "Depósito sin agua",
        Mensaje = "Rellena el depósito: la bomba no puede regar.",
        Nivel = "critica",
        FechaHora = new DateTime(2026, 12, 5, 18, 30, 0, DateTimeKind.Utc)
    };

    public static TheoryData<string> Tipos() => ["alerta", "verificacion", "recuperacion"];

    private static CorreoArmado Armar(string tipo) => tipo switch
    {
        "alerta" => PlantillasCorreo.Alerta(Critica),
        "verificacion" => PlantillasCorreo.CodigoVerificacion("Ana", "482913", 15),
        _ => PlantillasCorreo.CodigoRecuperacion("Ana", "482913", 15)
    };

    [Theory]
    [MemberData(nameof(Tipos))]
    public void Todos_TienenTextoPlanoYHtml_ConElPieYLaMarca(string tipo)
    {
        var correo = Armar(tipo);

        Assert.StartsWith("RiegoSmart IA", correo.Asunto);
        Assert.False(string.IsNullOrWhiteSpace(correo.Texto));
        Assert.DoesNotContain("<", correo.Texto); // el texto plano no lleva HTML
        Assert.StartsWith("<!DOCTYPE html>", correo.Html);
        foreach (var version in new[] { correo.Texto, System.Net.WebUtility.HtmlDecode(correo.Html) })
        {
            Assert.Contains("Te llega este correo porque", version);
            Assert.Contains("Mi perfil", version);
            Assert.Contains("Recibir alertas por correo", version);
        }
    }

    [Fact]
    public void Alerta_AsuntoConNivelYTitulo_YElMensajeEnLasDosVersiones()
    {
        var correo = PlantillasCorreo.Alerta(Critica);

        Assert.Equal("RiegoSmart IA · Alerta crítica: Depósito sin agua", correo.Asunto);
        Assert.Contains(Critica.Mensaje, correo.Texto);
        Assert.Contains("Rellena el depósito", System.Net.WebUtility.HtmlDecode(correo.Html));
        Assert.Contains("05/12/2026 18:30 UTC", correo.Texto);
        Assert.Contains("activado «Recibir alertas por correo»", correo.Texto);
    }

    [Theory]
    [InlineData("advertencia", "Advertencia")]
    [InlineData("info", "Aviso")]
    public void Alerta_OtrosNiveles(string nivel, string etiqueta)
    {
        var correo = PlantillasCorreo.Alerta(new Alerta { Titulo = "Temperatura alta", Mensaje = "m", Nivel = nivel });
        Assert.Equal($"RiegoSmart IA · {etiqueta}: Temperatura alta", correo.Asunto);
    }

    [Fact]
    public void Codigos_AsuntoConElCodigo_YDicenPorQueLlegan()
    {
        var verificacion = PlantillasCorreo.CodigoVerificacion("Ana", "482913", 15);
        var recuperacion = PlantillasCorreo.CodigoRecuperacion("Ana", "482913", 15);

        Assert.Equal("RiegoSmart IA: tu código de verificación es 482913", verificacion.Asunto);
        Assert.Equal("RiegoSmart IA: código para restablecer tu contraseña (482913)", recuperacion.Asunto);
        Assert.Contains("482913", verificacion.Texto);
        Assert.Contains("Vence en 15 minutos", recuperacion.Texto);
        Assert.Contains("se pidió un código para esta dirección", verificacion.Texto);
        Assert.Contains("tu contraseña no cambia", System.Net.WebUtility.HtmlDecode(recuperacion.Html));
    }

    [Fact]
    public void ElAsuntoNuncaTraeSaltosDeLinea()
    {
        var correo = PlantillasCorreo.Alerta(new Alerta { Titulo = "Uno\r\nBcc: otro@x.com", Mensaje = "m", Nivel = "critica" });

        Assert.DoesNotContain('\n', correo.Asunto);
        Assert.DoesNotContain('\r', correo.Asunto);
    }

    [Fact]
    public void Contenido_LlevaAsuntoTextoYHtml()
    {
        var correo = PlantillasCorreo.CodigoVerificacion("Ana", "482913", 15);
        var contenido = AcsCorreoNotificador.Contenido(correo);

        Assert.Equal(correo.Asunto, contenido.Subject);
        Assert.Equal(correo.Texto, contenido.PlainText);
        Assert.Equal(correo.Html, contenido.Html);
    }
}

/// <summary>El remitente: dirección completa hoy, dominio propio después.</summary>
public class RemitenteCorreoTests
{
    [Fact]
    public void ConRemitente_SeUsaTalCual()
    {
        var o = new AcsEmailOpciones { Remitente = " DoNotReply@abc.azurecomm.net " };
        Assert.Equal("DoNotReply@abc.azurecomm.net", o.DireccionRemitente);
    }

    [Fact]
    public void ConDominio_GanaAlRemitente()
    {
        var o = new AcsEmailOpciones { Remitente = "DoNotReply@abc.azurecomm.net", Dominio = "riegosmart.mx" };
        Assert.Equal("DoNotReply@riegosmart.mx", o.DireccionRemitente);

        o.UsuarioRemitente = "alertas";
        Assert.Equal("alertas@riegosmart.mx", o.DireccionRemitente);
    }

    [Fact]
    public void SinNinguno_NoEstaConfigurado()
    {
        Assert.Null(new AcsEmailOpciones().DireccionRemitente);
        Assert.False(new AcsCorreoNotificador(new AcsEmailOpciones { ConnectionString = "x" }).Configurado);
        Assert.True(new AcsCorreoNotificador(new AcsEmailOpciones { ConnectionString = "x", Dominio = "riegosmart.mx" }).Configurado);
    }

    [Fact]
    public void RevisionConfiguracion_AceptaRemitenteODominio()
    {
        static IReadOnlyList<string> Faltan(Dictionary<string, string?> v) =>
            Assert.Single(RevisionConfiguracion.Revisar(c => v.GetValueOrDefault(c)), s => s.Servicio == "Correo (ACS)").Faltantes;

        Assert.Empty(Faltan(new() { ["AcsEmail:ConnectionString"] = "x", ["AcsEmail:Dominio"] = "riegosmart.mx" }));
        Assert.Empty(Faltan(new() { ["AcsEmail:ConnectionString"] = "x", ["AcsEmail:Remitente"] = "a@b.azurecomm.net" }));
        Assert.Contains(Faltan(new() { ["AcsEmail:ConnectionString"] = "x" }), f => f.Contains("AcsEmail__Dominio"));
    }
}
