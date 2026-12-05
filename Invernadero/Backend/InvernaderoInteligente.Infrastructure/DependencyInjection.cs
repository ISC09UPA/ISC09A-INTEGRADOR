using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Infrastructure.Data;
using InvernaderoInteligente.Infrastructure.DataAccess;
using InvernaderoInteligente.Infrastructure.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using InvernaderoInteligente.Application.DTOs;

namespace InvernaderoInteligente.Infrastructure;

public static class DependencyInjection
{
    /// <summary>Registra el DbContext y los servicios de Infrastructure.</summary>
    public static IServiceCollection AddInfrastructure(
        this IServiceCollection services,
        string connectionString,
        bool usarSqlServer)
    {
        services.AddDbContext<InvernaderoDbContext>(opt =>
        {
            if (usarSqlServer)
                // Reintenta si la base serverless está pausada o hay un corte breve de red
                opt.UseSqlServer(connectionString, sql => sql.EnableRetryOnFailure());
            else
                opt.UseSqlite(connectionString);
        });

        services.AddScoped<ILecturaDao, LecturaDao>();
        services.AddScoped<IRiegoDao, RiegoDao>();
        services.AddScoped<ILecturaService, LecturaService>();
        services.AddScoped<IRiegoService, RiegoService>();
        services.AddScoped<IDiagnosticoDao, DiagnosticoDao>();
        services.AddScoped<IDiagnosticoService, DiagnosticoService>();
        services.AddScoped<IMedicionService, MedicionService>();
        services.AddScoped<IAlertaService, AlertaService>();
        services.AddScoped<IUsuarioService, UsuarioService>();
        services.AddScoped<IRegistroService, RegistroService>();
        services.AddScoped<IRecuperacionService, RecuperacionService>();
        services.AddScoped<IFotoCamaraService, FotoCamaraService>();
        services.AddScoped<LimpiezaFotosService>();
        services.AddScoped<IBitacoraComandos, BitacoraComandosService>();
        services.AddSingleton(TimeProvider.System);
        services.TryAddSingleton(new LecturasOpciones()); // Program.cs la sustituye con Lecturas__MinutosVigencia

        return services;
    }
}
