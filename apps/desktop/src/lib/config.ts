// Direcciones del backend. Para probar contra otro servidor se definen
// VITE_NEXE_API_URL y VITE_NEXE_WS_URL al compilar.
export const API_URL: string = import.meta.env.VITE_NEXE_API_URL || "https://nexeapi.decatron.net";
export const WS_URL: string = import.meta.env.VITE_NEXE_WS_URL || "wss://nexews.decatron.net/ws";
