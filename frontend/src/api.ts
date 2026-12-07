import { esFotoCompatible, TIPOS_FOTO } from './fotosFalla'

export class ErrorApi extends Error {
  readonly estado: number
  readonly codigo: string | undefined
  readonly reintentarEn: number | undefined

  constructor(mensaje: string, estado: number, codigo?: string, reintentarEn?: number) {
    super(mensaje)
    this.name = 'ErrorApi'
    this.estado = estado
    this.codigo = codigo
    this.reintentarEn = reintentarEn
  }
}

export function mensajeError(error: unknown, alternativa: string) {
  return error instanceof ErrorApi ? error.message : alternativa
}

export type OpcionesApi = RequestInit & { formato?: 'foto' | 'zip' }

export async function llamarApi<T>(
  ruta: "/auth/credenciales-demo" | "/auth/login" | "/auth/register" | "/auth/me" | "/auth/logout" | "/activos" | `/activos?${string}` | `/activos/${number}` | "/fallas" | `/fallas?${string}`
    | "/sedes" | `/sedes/${number}`
    | `/equipos/${number}/historial?${string}`
    | `/fallas/${number}` | `/fallas/${number}/fotos/${number}` | "/notificaciones" | `/notificaciones?${string}` | `/notificaciones/${number}/leida`
    | "/ordenes" | `/ordenes?${string}` | `/ordenes/${number}` | `/ordenes/${number}/estado` | `/ordenes/${number}/cierre` | `/ordenes/${number}/fotos/${number}` | `/ordenes/tecnicos?${string}`
    | "/repuestos" | `/repuestos?${string}` | `/repuestos/${number}` | `/repuestos/${number}/movimientos`
    | "/preventivos" | `/preventivos/${number}` | "/preventivos/evaluar"
    | "/dashboard/metricas" | `/dashboard/metricas?sede_id=${number}`
    | "/respaldos/exportar" | "/respaldos/restaurar"
    | "/suscripciones" | "/suscripciones/checkout" | `/suscripciones/${number}/cancelar` | `/suscripciones/${number}/simular-pago`
    | "/usuarios" | `/usuarios/${number}/sede` | "/integraciones/erp" | "/integraciones/erp/clave",
  opciones: OpcionesApi = {},
  token?: string,
): Promise<T> {
  const { formato, ...peticion } = opciones
  const headers = new Headers(peticion.headers)
  const tiposAceptados = formato === 'foto' ? TIPOS_FOTO : formato === 'zip' ? ['application/zip'] : []
  headers.set('Accept', [...tiposAceptados, 'application/json'].join(', '))
  if (peticion.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  if (token) headers.set('Authorization', 'Bearer ' + token)

  let respuesta: Response
  try {
    respuesta = await fetch('/api' + ruta, { ...peticion, headers, cache: 'no-store' })
  } catch (error) {
    if (opciones.signal?.aborted) throw error
    throw new ErrorApi('No se pudo conectar con el servidor. Revisa la conexión e inténtalo de nuevo.', 0)
  }

  if (!respuesta.ok) {
    const cuerpo: unknown = await respuesta.json().catch(() => null)
    const mensaje = typeof cuerpo === 'object' && cuerpo && 'mensaje' in cuerpo
      && typeof cuerpo.mensaje === 'string' ? cuerpo.mensaje : 'No se pudo completar la solicitud.'
    const codigo = typeof cuerpo === 'object' && cuerpo && 'codigo' in cuerpo
      && typeof cuerpo.codigo === 'string' ? cuerpo.codigo : undefined
    const segundos = Number(respuesta.headers.get('Retry-After'))
    const reintentarEn = Number.isFinite(segundos) && segundos > 0 ? segundos : undefined

    throw new ErrorApi(mensaje, respuesta.status, codigo, reintentarEn)
  }

  if (respuesta.status === 204) return undefined as T

  if (formato === 'zip') {
    if (respuesta.headers.get('Content-Type')?.split(';')[0] !== 'application/zip') {
      throw new ErrorApi('La respuesta no contiene un respaldo ZIP.', respuesta.status)
    }
    const archivo = await respuesta.blob()
    if (!archivo.size) throw new ErrorApi('Se recibió un respaldo vacío.', respuesta.status)
    return archivo as T
  }

  if (formato === 'foto') {
    const foto = await respuesta.blob()
    if (!esFotoCompatible(foto.type) || foto.size === 0) {
      throw new ErrorApi('El servidor devolvió una fotografía que no se pudo leer.', respuesta.status)
    }
    return foto as T
  }

  try {
    return await respuesta.json() as T
  } catch (error) {
    if (opciones.signal?.aborted) throw error
    throw new ErrorApi('El servidor devolvió una respuesta que no se pudo leer.', respuesta.status)
  }
}

