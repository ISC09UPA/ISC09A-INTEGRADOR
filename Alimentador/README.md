# Alimentador inteligente de mascotas

Código de Ricardo integrado con Azure. La guía vigente para configurar y probar está en [INTEGRACION.md](INTEGRACION.md); las rutas están en [CONTRATO-API.md](CONTRATO-API.md).

La app trabaja con **perro, gato y conejo**. La Raspberry captura cuatro imágenes y .NET consulta el modelo publicado; las razas se agrupan como perro. Se conservan el login, las mascotas, el historial y la base de datos de Ricardo. Las fotos permanecen privadas. El motor está deshabilitado por defecto durante las pruebas.

Carpetas: `Backend` (.NET 10), `Frontend/mobile` (Expo), `Codigos_raps` (Python para Raspberry) y `Database` (esquema SQL).

La integración local no equivale a un despliegue completo: revisar los pendientes de Azure y hardware en la guía antes de probar desde la app.
