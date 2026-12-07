import { useEffect, useState } from 'react'
import type { CredencialDemo, Rol } from '../../backend/src/dominio'
import { Dialogo } from './Dialogo'
import { Icono } from './Icono'
import { ErrorApi, llamarApi, mensajeError } from './api'
import './credenciales-demo.css'

const roles: Record<Rol, string> = {
  JEFATURA: 'Jefatura', SUPERVISOR: 'Supervisor', TECNICO: 'Técnico',
  TRABAJADOR: 'Trabajador', BODEGA: 'Bodega',
}

type Props = {
  bloqueado: boolean
  alSeleccionar: (cuenta: CredencialDemo) => void
}

export function CredencialesDemo({ bloqueado, alSeleccionar }: Props) {
  const [abierto, setAbierto] = useState(false)
  return (
    <>
      <button className="boton-texto enlace-demo" type="button" disabled={bloqueado}
        aria-haspopup="dialog" onClick={() => setAbierto(true)}>
        <Icono nombre="cuenta" />Ver credenciales de prueba
      </button>
      {abierto && <ListaCredenciales alCerrar={() => setAbierto(false)} alSeleccionar={cuenta => {
        alSeleccionar(cuenta)
        setAbierto(false)
      }} />}
    </>
  )
}

type Estado = { tipo: 'cargando' } | { tipo: 'error'; mensaje: string } | { tipo: 'listo'; cuentas: CredencialDemo[] }

function ListaCredenciales({ alCerrar, alSeleccionar }: Pick<Props, 'alSeleccionar'> & { alCerrar: () => void }) {
  const [estado, setEstado] = useState<Estado>({ tipo: 'cargando' })
  const [intento, setIntento] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    llamarApi<CredencialDemo[]>('/auth/credenciales-demo', {
      headers: { 'X-SIGEM-Demo': '1' }, signal: controller.signal,
    }).then(cuentas => {
      if (!controller.signal.aborted) setEstado({ tipo: 'listo', cuentas })
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return
      const mensaje = error instanceof ErrorApi && error.estado === 404
        ? 'Esta base de datos no contiene cuentas de prueba con las claves de este computador.'
        : mensajeError(error, 'No se pudieron cargar las cuentas de prueba.')
      setEstado({ tipo: 'error', mensaje })
    })
    return () => controller.abort()
  }, [intento])

  return (
    <Dialogo titulo="Credenciales de prueba" alCerrar={alCerrar} amplio>
      {estado.tipo === 'cargando' && <p role="status">Comprobando las cuentas locales…</p>}
      {estado.tipo === 'error' && <>
        <p className="aviso aviso-error" role="alert">{estado.mensaje}</p>
        <button className="boton boton-secundario" type="button" onClick={() => {
          setEstado({ tipo: 'cargando' })
          setIntento(v => v + 1)
        }}>Reintentar</button>
      </>}
      {estado.tipo === 'listo' && <ul className="cuentas-demo">
        {estado.cuentas.map(cuenta => (
          <li key={cuenta.rol}>
            <div>
              <strong>{roles[cuenta.rol]}</strong>
              <dl>
                <dt>RUT</dt><dd>{cuenta.rut}</dd>
                <dt>Contraseña</dt><dd><code>{cuenta.password}</code></dd>
              </dl>
            </div>
            <button className="boton boton-secundario" type="button"
              aria-label={'Autocompletar datos de ' + roles[cuenta.rol]} onClick={() => alSeleccionar(cuenta)}>
              Autocompletar
            </button>
          </li>
        ))}
      </ul>}
    </Dialogo>
  )
}
