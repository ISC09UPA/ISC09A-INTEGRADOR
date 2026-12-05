using System.Net.Http.Json;
using InvernaderoInteligente.API.Controllers;

namespace InvernaderoInteligente.Tests;

public sealed class CsvFormulasTests(ApiPruebas api) : IClassFixture<ApiPruebas>
{
    [Theory]
    [InlineData("=HYPERLINK(\"http://x\")", "'=HYPERLINK(\"http://x\")")]
    [InlineData("+1+1", "'+1+1")]
    [InlineData("-2+3", "'-2+3")]
    [InlineData("@SUM(A1)", "'@SUM(A1)")]
    [InlineData("\tTAB", "'\tTAB")]
    [InlineData("DHT22-01", "DHT22-01")]
    [InlineData("", "")]
    [InlineData(null, null)]
    public void EscaparTexto_NeutralizaFormulas(string? valor, string? esperado)
    {
        Assert.Equal(esperado, LecturasController.EscaparTexto(valor));
    }

    [Fact]
    public async Task ElCsvNoLlevaFormulasEjecutables_YLosNegativosQuedanIgual()
    {
        var sensor = $"=CMD|{Guid.NewGuid():N}"[..30];
        (await api.CreateClient().PostAsJsonAsync("/api/Lecturas", new
        {
            sensorId = sensor, tipo = "temperatura", valor = -5.5, unidad = "°C", invernaderoId = 77
        })).EnsureSuccessStatusCode();

        var operador = await SesionesPruebas.OperadorAsync(api);
        var csv = await operador.GetStringAsync("/api/Lecturas/exportar.csv?invernaderoId=77");

        Assert.Contains($"'{sensor}", csv);
        Assert.DoesNotContain($",{sensor}", csv);
        Assert.Contains(",-5.5,", csv);
    }
}
