using InvernaderoInteligente.Domain.Entities;
using InvernaderoInteligente.Infrastructure.Data;
using InvernaderoInteligente.Infrastructure.Services;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

namespace InvernaderoInteligente.Tests;

public class AcsCorreoNotificadorTests
{
    [Fact]
    public void Configurado_SoloRequiereConnectionStringYRemitente()
    {
        var sinDestinatarios = new AcsCorreoNotificador(new AcsEmailOpciones
        {
            ConnectionString = "endpoint=https://x.communication.azure.com/;accesskey=abc",
            Remitente = "DoNotReply@x.azurecomm.net"
        });
        Assert.True(sinDestinatarios.Configurado);

        Assert.False(new AcsCorreoNotificador(new AcsEmailOpciones { Remitente = "a@b.com" }).Configurado);
        Assert.False(new AcsCorreoNotificador(new AcsEmailOpciones { ConnectionString = "x" }).Configurado);
    }

    [Fact]
    public void CombinarDestinatarios_UneUsuariosYFijosSinDuplicados()
    {
        var resultado = AcsCorreoNotificador.CombinarDestinatarios(
            ["ana@x.com", "luis@x.com", " "],
            ["ANA@x.com", " extra@x.com ", "luis@x.com"]);

        Assert.Equal(["ana@x.com", "luis@x.com", "extra@x.com"], resultado);
    }

    [Fact]
    public void ListaDestinatarios_AceptaComaYPuntoYComa()
    {
        var opciones = new AcsEmailOpciones { Destinatarios = "a@x.com; b@x.com,,c@x.com" };
        Assert.Equal(["a@x.com", "b@x.com", "c@x.com"], opciones.ListaDestinatarios);
    }

    [Fact]
    public async Task EnviarAsync_SinDestinatariosNoEnviaNada()
    {
        // Cadena inválida: si intentara crear el cliente de ACS fallaría
        var notificador = new AcsCorreoNotificador(new AcsEmailOpciones
        {
            ConnectionString = "no-valida",
            Remitente = "DoNotReply@x.azurecomm.net"
        });
        Assert.Equal(0, await notificador.EnviarAsync(new Alerta { Titulo = "t", Mensaje = "m" }, []));
    }

    [Fact]
    public async Task EnviarAsync_SinConfiguracionNoEnviaNada()
    {
        var notificador = new AcsCorreoNotificador(new AcsEmailOpciones { Destinatarios = "a@x.com" });
        Assert.Equal(0, await notificador.EnviarAsync(new Alerta { Titulo = "t", Mensaje = "m" }, ["b@x.com"]));
    }
}

public sealed class UsuarioServiceAlertasTests : IDisposable
{
    private readonly SqliteConnection _conexion = new("Data Source=:memory:");
    private readonly InvernaderoDbContext _db;

    public UsuarioServiceAlertasTests()
    {
        _conexion.Open();
        _db = new InvernaderoDbContext(new DbContextOptionsBuilder<InvernaderoDbContext>().UseSqlite(_conexion).Options);
        _db.Database.EnsureCreated();
    }

    public void Dispose()
    {
        _db.Dispose();
        _conexion.Dispose();
    }

    private Usuario Agregar(string email, bool activo = true, bool recibir = true, bool verificado = true)
    {
        var u = new Usuario { Nombre = email, Email = email, PasswordHash = "x", Activo = activo, RecibirAlertas = recibir, EmailVerificado = verificado };
        _db.Usuarios.Add(u);
        _db.SaveChanges();
        return u;
    }

    [Fact]
    public async Task ObtenerCorreos_SoloActivosQueQuierenAlertas()
    {
        Agregar("si@x.com");
        Agregar("inactivo@x.com", activo: false);
        Agregar("nolas@x.com", recibir: false);
        Agregar("sinverificar@x.com", verificado: false);

        var correos = await new UsuarioService(_db).ObtenerCorreosParaAlertasAsync();

        Assert.Equal(["si@x.com"], correos);
    }

    [Fact]
    public async Task EmailVerificado_PorDefectoTrue_ParaUsuariosQueYaExistian()
    {
        // Fila insertada sin la columna (como las cuentas previas al cambio): queda verificada
        await _db.Database.ExecuteSqlRawAsync(
            "INSERT INTO Usuarios (Nombre, Email, PasswordHash, Rol, Activo, CreadoEn) VALUES ('Viejo', 'viejo@x.com', 'x', 'admin', 1, '2026-01-01')");
        var viejo = await _db.Usuarios.AsNoTracking().SingleAsync(u => u.Email == "viejo@x.com");
        Assert.True(viejo.EmailVerificado);
        Assert.Equal(0, viejo.IntentosVerificacion);

        // Y un false explícito sí se guarda
        var nuevo = Agregar("nuevo@x.com", verificado: false);
        _db.ChangeTracker.Clear();
        Assert.False((await _db.Usuarios.FindAsync(nuevo.Id))!.EmailVerificado);
    }

    [Fact]
    public async Task RecibirAlertas_PorDefectoTrue_YFalseSeGuardaAlCrear()
    {
        var porDefecto = Agregar("a@x.com");
        var desactivado = Agregar("b@x.com", recibir: false);
        _db.ChangeTracker.Clear();

        Assert.True((await _db.Usuarios.FindAsync(porDefecto.Id))!.RecibirAlertas);
        Assert.False((await _db.Usuarios.FindAsync(desactivado.Id))!.RecibirAlertas);
    }

    [Fact]
    public async Task CambiarRecibirAlertas_ActualizaYDevuelveDto()
    {
        var u = Agregar("a@x.com");
        var servicio = new UsuarioService(_db);

        var dto = await servicio.CambiarRecibirAlertasAsync(u.Id, false);
        Assert.NotNull(dto);
        Assert.False(dto.RecibirAlertas);
        Assert.Empty(await servicio.ObtenerCorreosParaAlertasAsync());

        dto = await servicio.CambiarRecibirAlertasAsync(u.Id, true);
        Assert.True(dto!.RecibirAlertas);
        Assert.Equal(["a@x.com"], await servicio.ObtenerCorreosParaAlertasAsync());
    }

    [Fact]
    public async Task CambiarRecibirAlertas_UsuarioInexistenteOInactivo_DevuelveNull()
    {
        var inactivo = Agregar("i@x.com", activo: false);
        var servicio = new UsuarioService(_db);

        Assert.Null(await servicio.CambiarRecibirAlertasAsync(999, true));
        Assert.Null(await servicio.CambiarRecibirAlertasAsync(inactivo.Id, true));
    }
}
