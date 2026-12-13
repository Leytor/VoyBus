import { useCallback, useState } from 'react';

/**
 * Envío de formularios administrativos: estado de carga, mensaje general y errores por
 * campo a partir de error.details del backend ({ campo: 'mensaje' }).
 */
export function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});

  const submit = useCallback(async (action) => {
    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      return await action();
    } catch (e) {
      setError(e.message);
      if (e.details && typeof e.details === 'object') {
        const fields = {};
        Object.entries(e.details).forEach(([k, v]) => {
          if (typeof v === 'string') fields[k] = v;
        });
        setFieldErrors(fields);
      }
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);

  return { busy, error, fieldErrors, submit, setError };
}
