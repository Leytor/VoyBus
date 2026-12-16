import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import * as Location from 'expo-location';
import { useMartinApi } from '../martin-common/MartinApiContext';
import { GPS_STALE_SECONDS, POLL_INTERVAL_MS } from '../martin-common/theme';

/** VEH-01: transmite lecturas reales, nuevas y en orden, solo en primer plano. */
export function useTripGps(tripId, { enabled = true } = {}) {
  const api = useMartinApi();
  const [permission, setPermission] = useState('checking');
  const [position, setPosition] = useState(null);
  const [lastAcceptedAt, setLastAcceptedAt] = useState(null);
  const [lastPassedSequence, setLastPassedSequence] = useState(null);
  const [sendError, setSendError] = useState(null);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useFocusEffect(useCallback(() => {
    if (!enabled || !tripId) return undefined;
    let cancelled = false;
    let subscription;
    let granted = false;
    let latest = null;
    let latestTime = -Infinity;
    let acceptedTime = -Infinity;
    let discardThrough = -Infinity;
    let lastAttempt = -Infinity;
    let sending = false;
    let obtaining = false;
    const options = { accuracy: Location.Accuracy.High, timeInterval: POLL_INTERVAL_MS, distanceInterval: 0 };
    const foreground = () => !cancelled && AppState.currentState === 'active';

    setPermission('checking');
    setPosition(null);
    setLastAcceptedAt(null);
    setLastPassedSequence(null);
    setSendError(null);
    setNow(Date.now());

    function locationError(error) {
      if (!cancelled) setSendError({ code: 'GPS_ERROR', message: `GPS no disponible: ${error?.message || String(error)}` });
    }

    async function send() {
      if (!foreground() || !granted || sending || !latest) return;
      const sample = latest;
      const time = Date.parse(sample.sampledAt);
      // No convertir una lectura en un heartbeat ficticio. No reenviar aceptadas ni rechazadas.
      if (time <= Math.max(acceptedTime, discardThrough) || Date.now() - lastAttempt < POLL_INTERVAL_MS - 500) return;
      if (Date.now() - time > GPS_STALE_SECONDS * 1000) {
        discardThrough = time;
        return;
      }
      sending = true;
      lastAttempt = Date.now();
      try {
        const result = await api.sendLocation(tripId, sample);
        acceptedTime = time;
        if (cancelled) return;
        setLastAcceptedAt(new Date(time));
        setLastPassedSequence(result.lastPassedSequence);
        setSendError(null);
      } catch (error) {
        // Solo reintentar errores de transporte/servidor; una lectura inválida requiere una nueva medición.
        if (error?.status >= 400 && error.status < 500) discardThrough = Math.max(discardThrough, time);
        if (!cancelled) setSendError(error);
      } finally {
        sending = false;
      }
    }

    function observe(location) {
      if (!foreground() || !location || !Number.isFinite(location.timestamp)) return;
      const time = location.timestamp;
      if (time <= latestTime || Date.now() - time > GPS_STALE_SECONDS * 1000) return;
      const { latitude, longitude, accuracy } = location.coords;
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
      latestTime = time;
      latest = { latitude, longitude, accuracyMeters: accuracy ?? null, sampledAt: new Date(time).toISOString() };
      setPosition(latest);
      void send();
    }

    async function obtainFresh() {
      if (!foreground() || !granted || obtaining) return;
      obtaining = true;
      try {
        // Algunos teléfonos dejan de emitir eventos watch al estar inmóviles.
        // Pedir una medición actual, nunca reutilizar getLastKnownPosition ni cambiar su timestamp.
        const location = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
        observe(location);
      } catch (error) {
        if (foreground()) locationError(error);
      } finally {
        obtaining = false;
      }
    }

    function tick() {
      if (!foreground() || !granted) return;
      void send();
      if (!latest || Date.now() - latestTime >= POLL_INTERVAL_MS || latestTime <= discardThrough) void obtainFresh();
    }

    async function start() {
      try {
        let status = await Location.getForegroundPermissionsAsync();
        if (cancelled) return;
        if (!status.granted && status.canAskAgain) status = await Location.requestForegroundPermissionsAsync();
        if (cancelled) return;
        granted = status.granted;
        setPermission(granted ? 'granted' : 'denied');
        if (!granted) return;
        void obtainFresh();
        subscription = await Location.watchPositionAsync(options, observe, (reason) => {
          if (foreground()) locationError(reason);
        });
        if (cancelled) subscription.remove();
      } catch (error) {
        locationError(error);
      }
    }

    void start();
    const timer = setInterval(tick, POLL_INTERVAL_MS);
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') tick();
    });
    return () => {
      cancelled = true;
      clearInterval(timer);
      appState.remove();
      subscription?.remove();
    };
  }, [api, enabled, tripId]));

  const secondsWithoutUpdate = lastAcceptedAt ? Math.max(0, Math.round((now - lastAcceptedAt.getTime()) / 1000)) : null;
  return { permission, position, lastAcceptedAt, lastPassedSequence, sendError, secondsWithoutUpdate,
    stale: secondsWithoutUpdate === null || secondsWithoutUpdate > GPS_STALE_SECONDS };
}
