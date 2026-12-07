import { useRef, useState, type ChangeEvent } from 'react'
import { useAuth } from './AuthContext'
import { Dialogo } from './Dialogo'
import { Icono } from './Icono'
import { mensajeError } from './api'

const maximoZip = 128 * 1024 * 1024

export function RespaldosLocales() {
  const { solicitar, terminarSesionRestaurada } = useAuth()
  const [archivo, setArchivo] = useState<File | null>(null)
  const [confirmando, setConfirmando] = useState(false)
  const [operacion, setOperacion] = useState<'exportar' | 'restaurar' | null>(null)
  const [aviso, setAviso] = useState('')
  const [error, setError] = useState('')
  const bloqueo = useRef(false)

  function elegir(evento: ChangeEvent<HTMLInputElement>) {
    const seleccionado = evento.target.files?.[0] ?? null
    setAviso('')
    setError('')
    if (seleccionado && (!seleccionado.size || seleccionado.size > maximoZip)) {
      setError('Elige un ZIP con contenido y de hasta 128 MiB.')
      evento.target.value = ''
      setArchivo(null)
      return
    }
    setArchivo(seleccionado)
  }

  async function descargar() {
    if (bloqueo.current) return
    bloqueo.current = true
    setOperacion('exportar')
    setError('')
    setAviso('')
    try {
      const zip = await solicitar<Blob>('/respaldos/exportar', { formato: 'zip' })
      const url = URL.createObjectURL(zip)
      const enlace = document.createElement('a')
      enlace.href = url
      enlace.download = 'SIGEM-respaldo-' + new Date().toISOString().slice(0, 19).replaceAll(':', '-') + '.zip'
      document.body.append(enlace)
      enlace.click()
      enlace.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
      setAviso('Respaldo preparado. Elige dónde guardar el archivo ZIP.')
    } catch (fallo) {
      setError(mensajeError(fallo, 'No se pudo descargar el respaldo.'))
    } finally {
      bloqueo.current = false
      setOperacion(null)
    }
  }

  async function restaurar() {
    if (bloqueo.current || !archivo) return
    bloqueo.current = true
    setOperacion('restaurar')
    setError('')
    setAviso('')
    try {
      await solicitar<void>('/respaldos/restaurar', {
        method: 'POST', headers: { 'Content-Type': 'application/zip' }, body: archivo,
      })
      terminarSesionRestaurada()
    } catch (fallo) {
      setConfirmando(false)
      setError(mensajeError(fallo, 'No se pudo restaurar el archivo.'))
    } finally {
      bloqueo.current = false
      setOperacion(null)
    }
  }

  return (
    <section aria-labelledby="titulo-respaldos">
      <h1 id="titulo-respaldos">Respaldos Locales</h1>
      <div className="respaldos-tarjetas">
        <section className="panel">
          <h2>Guardar una copia</h2>
          <p>El ZIP incluye la base de datos de SIGEM y las fotografías de las fallas de este computador. Guárdalo en un lugar privado.</p>
          <button type="button" className="boton boton-primario" onClick={descargar} disabled={!!operacion}>
            <Icono nombre="guardar" />{operacion === 'exportar' ? 'Preparando respaldo…' : 'Descargar Respaldo Completo'}
          </button>
        </section>
        <section className="panel">
          <h2>Recuperar una copia</h2>
          <p>Restaurar reemplaza los registros y las fotos actuales. Puedes descargar una copia antes de continuar.</p>
          <div className="campo">
            <label htmlFor="archivo-respaldo">Respaldo de SIGEM (.zip)</label>
            <input id="archivo-respaldo" type="file" accept=".zip,application/zip" onChange={elegir} disabled={!!operacion} />
          </div>
          <button type="button" className="boton boton-secundario" disabled={!archivo || !!operacion}
            onClick={() => { setAviso(''); setError(''); setConfirmando(true) }}>
            <Icono nombre="sincronizar" />Restaurar desde Respaldo
          </button>
        </section>
      </div>
      {aviso && <p className="aviso aviso-exito" role="status">{aviso}</p>}
      {error && <p className="aviso aviso-error" role="alert">{error}</p>}
      {confirmando && archivo && <Dialogo titulo="¿Reemplazar los datos actuales?" ocupado={!!operacion} alCerrar={() => setConfirmando(false)}>
        <p>Se usarán los datos y las fotografías de <strong>{archivo.name}</strong>. Los cambios posteriores al respaldo se perderán. Al terminar deberás volver a iniciar sesión.</p>
        <div className="dialogo-acciones">
          <button type="button" className="boton boton-secundario" disabled={!!operacion} onClick={() => setConfirmando(false)}>Cancelar</button>
          <button type="button" className="boton boton-peligro" disabled={!!operacion} onClick={restaurar}>
            {operacion === 'restaurar' ? 'Restaurando…' : 'Sí, restaurar respaldo'}
          </button>
        </div>
      </Dialogo>}
    </section>
  )
}
