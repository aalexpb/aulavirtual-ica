import { useEffect, useState } from 'react';
import { Settings2, X } from 'lucide-react';
import type { MediaPreferences } from '../types/classroom';

interface DeviceSettingsModalProps {
  open: boolean;
  preferences: MediaPreferences;
  onClose: () => void;
  onChangeDevice: (kind: 'audioInputId' | 'videoInputId' | 'audioOutputId', deviceId: string) => void;
}

export function DeviceSettingsModal({
  open,
  preferences,
  onClose,
  onChangeDevice,
}: DeviceSettingsModalProps) {
  const [audioInputs, setAudioInputs] = useState<MediaDeviceInfo[]>([]);
  const [videoInputs, setVideoInputs] = useState<MediaDeviceInfo[]>([]);
  const [audioOutputs, setAudioOutputs] = useState<MediaDeviceInfo[]>([]);

  useEffect(() => {
    if (!open || !navigator.mediaDevices?.enumerateDevices) return;
    navigator.mediaDevices
      .enumerateDevices()
      .then((devices) => {
        setAudioInputs(devices.filter((d) => d.kind === 'audioinput'));
        setVideoInputs(devices.filter((d) => d.kind === 'videoinput'));
        setAudioOutputs(devices.filter((d) => d.kind === 'audiooutput'));
      })
      .catch(() => {});
  }, [open]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="device-settings-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
    >
      <div className="w-full max-w-md rounded-2xl bg-[#0a1a30] border border-[#1c3556] p-6 space-y-5 shadow-2xl">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Settings2 className="w-5 h-5 text-[#e7c77f]" aria-hidden="true" />
            <h2 id="device-settings-title" className="font-display text-xl font-semibold text-[#f8fafc]">
              Dispositivos de audio y video
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar configuración"
            className="h-8 w-8 rounded-lg hover:bg-[#0d1f38] text-[#9db2cb] hover:text-[#f8fafc] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <label htmlFor="live-mic-select" className="block text-xs font-medium text-[#b4c5dc] mb-1.5">
              Micrófono
            </label>
            <select
              id="live-mic-select"
              value={preferences.audioInputId}
              onChange={(e) => onChangeDevice('audioInputId', e.target.value)}
              className="w-full rounded-xl bg-[#061121] border border-[#1c3556] px-3.5 py-2.5 text-sm text-[#f8fafc] focus:outline-none focus:border-[#e7c77f]"
            >
              {audioInputs.length === 0 ? (
                <option value="">Micrófono predeterminado</option>
              ) : (
                audioInputs.map((d, i) => (
                  <option key={d.deviceId || i} value={d.deviceId}>
                    {d.label || `Micrófono ${i + 1}`}
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label htmlFor="live-cam-select" className="block text-xs font-medium text-[#b4c5dc] mb-1.5">
              Cámara
            </label>
            <select
              id="live-cam-select"
              value={preferences.videoInputId}
              onChange={(e) => onChangeDevice('videoInputId', e.target.value)}
              className="w-full rounded-xl bg-[#061121] border border-[#1c3556] px-3.5 py-2.5 text-sm text-[#f8fafc] focus:outline-none focus:border-[#e7c77f]"
            >
              {videoInputs.length === 0 ? (
                <option value="">Cámara predeterminada</option>
              ) : (
                videoInputs.map((d, i) => (
                  <option key={d.deviceId || i} value={d.deviceId}>
                    {d.label || `Cámara ${i + 1}`}
                  </option>
                ))
              )}
            </select>
          </div>

          {audioOutputs.length > 0 && (
            <div>
              <label htmlFor="live-out-select" className="block text-xs font-medium text-[#b4c5dc] mb-1.5">
                Altavoces / Audífonos
              </label>
              <select
                id="live-out-select"
                value={preferences.audioOutputId}
                onChange={(e) => onChangeDevice('audioOutputId', e.target.value)}
                className="w-full rounded-xl bg-[#061121] border border-[#1c3556] px-3.5 py-2.5 text-sm text-[#f8fafc] focus:outline-none focus:border-[#e7c77f]"
              >
                {audioOutputs.map((d, i) => (
                  <option key={d.deviceId || i} value={d.deviceId}>
                    {d.label || `Salida de audio ${i + 1}`}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="pt-2 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl bg-[#e7c77f] hover:bg-[#f1d89b] text-[#061121] text-sm font-semibold transition-colors cursor-pointer"
          >
            Listo
          </button>
        </div>
      </div>
    </div>
  );
}
