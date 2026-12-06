# Alimentador inteligente de mascotas

**Rama de respaldo `los-temerarios`:** usa la cámara de la laptop y mantiene sensores/motor en Raspberry Pi 4. Sigue [RESPALDO-LAPTOP.md](RESPALDO-LAPTOP.md). La versión con cámara CSI permanece en `carlos/alimentador`.

Código de Ricardo integrado con Azure. La guía vigente para configurar y probar está en [INTEGRACION.md](INTEGRACION.md); las rutas están en [CONTRATO-API.md](CONTRATO-API.md).

La app trabaja con **perro, gato y conejo**. La Raspberry captura cuatro imágenes y .NET consulta el modelo publicado; las razas se agrupan como perro. Se conservan el login, las mascotas, el historial y la base de datos de Ricardo. Las fotos permanecen privadas. El motor está deshabilitado por defecto durante las pruebas.

Carpetas: `Backend` (.NET 10), `Frontend/mobile` (Expo), `Codigos_raps` (Python para Raspberry) y `Database` (esquema SQL).

La app y la API están publicadas en Azure. Para usar la copia de Git en otra computadora, revisa [PARA-RICARDO.md](PARA-RICARDO.md). La revisión de requisitos y lo que todavía falta está en [REVISION-RUBRICAS.md](REVISION-RUBRICAS.md); las pruebas físicas aún no se han acreditado.
