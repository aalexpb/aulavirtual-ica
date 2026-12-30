import type { AttendanceRecord } from '../types/classroom';

export const ICA_LOGO_PATH = '/assets/aistudio/NUEVO_LOGO_ICA_blanco_12d75294.png';

export const ICA_PLATFORM_LINKS = [
  {
    label: 'Idiomasconalex.com',
    href: 'https://idiomasconalex.com/',
  },
  {
    label: 'BibliotICA',
    href: 'https://bibliotica.idiomasconalex.com/',
  },
  {
    label: 'theVINCIMentor',
    href: 'https://thevincimentor.idiomasconalex.com/',
  },
] as const;

export function buildRoomShareUrl(roomCode: string): string {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('sala', roomCode);
  return url.toString();
}

export function buildWhatsAppShareUrl(
  courseName: string,
  roomCode: string,
  shareUrl: string,
): string {
  const message = [
    `Hola, te comparto el acceso a nuestra clase en vivo de *${courseName}* en *Aula Virtual ICA*:`,
    '',
    `Enlace directo: ${shareUrl}`,
    `Código de aula: ${roomCode}`,
    '',
    'Te esperamos en Idiomas con Alex.',
  ].join('\n');
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

export function extractRoomCodeFromInput(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return '';

  try {
    if (/^https?:\/\//i.test(trimmed)) {
      const parsed = new URL(trimmed);
      const fromQuery = parsed.searchParams.get('sala');
      if (fromQuery) {
        return fromQuery.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
      }
    }
  } catch {
    // Fall back to direct code normalization
  }

  const queryMatch = trimmed.match(/[?&]sala=([A-Za-z0-9-]+)/i);
  if (queryMatch?.[1]) {
    return queryMatch[1].toUpperCase();
  }

  return trimmed.toUpperCase().replace(/[^A-Z0-9-]/g, '');
}

export function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

export function formatTimeShort(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString('es-ES', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDateSpanish(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString('es-ES', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

export function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'IC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export interface TextSegment {
  type: 'text' | 'link';
  value: string;
  href?: string;
}

const URL_REGEX = /(https?:\/\/[^\s<>"']+)/gi;

export function parseSafeTextSegments(text: string): TextSegment[] {
  const segments: TextSegment[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(URL_REGEX)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      segments.push({ type: 'text', value: text.slice(lastIndex, idx) });
    }

    let rawUrl = match[0];
    let trailing = '';
    while (/[.,;:!?)]$/.test(rawUrl)) {
      trailing = rawUrl.slice(-1) + trailing;
      rawUrl = rawUrl.slice(0, -1);
    }

    let safeHref: string | null = null;
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        safeHref = parsed.toString();
      }
    } catch {
      safeHref = null;
    }

    if (safeHref) {
      segments.push({ type: 'link', value: rawUrl, href: safeHref });
    } else {
      segments.push({ type: 'text', value: rawUrl });
    }

    if (trailing) {
      segments.push({ type: 'text', value: trailing });
    }

    lastIndex = idx + match[0].length;
  }

  if (lastIndex < text.length) {
    segments.push({ type: 'text', value: text.slice(lastIndex) });
  }

  return segments;
}

function escapeCsvCell(value: string): string {
  // Guard against spreadsheet formula injection
  const neutralized = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

function sanitizeFileSlug(value: string): string {
  return (
    value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 48) || 'Clase'
  );
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function downloadAttendanceCsv(
  courseName: string,
  roomCode: string,
  records: AttendanceRecord[],
): void {
  const now = Date.now();
  const headers = [
    'Curso',
    'Código de aula',
    'Participante',
    'Rol',
    'Hora de ingreso',
    'Hora de salida',
    'Duración (min)',
    'Estado',
  ];

  const rows = records.map((rec) => {
    const endTime = rec.leftAt ?? now;
    const durationMin = Math.max(1, Math.round((endTime - rec.joinedAt) / 60000));
    return [
      courseName,
      roomCode,
      rec.name,
      rec.role === 'host' ? 'Docente' : 'Estudiante',
      formatTimeShort(rec.joinedAt),
      rec.leftAt ? formatTimeShort(rec.leftAt) : 'En clase',
      String(durationMin),
      rec.status === 'presente' ? 'Presente' : 'Desconectado',
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  const csvContent = `\uFEFF${headers.map(escapeCsvCell).join(',')}\n${rows.join('\n')}\n`;
  const dateStamp = new Date().toISOString().slice(0, 10);
  const filename = `Asistencia_ICA_${sanitizeFileSlug(courseName)}_${dateStamp}.csv`;
  triggerBlobDownload(new Blob([csvContent], { type: 'text/csv;charset=utf-8;' }), filename);
}

export function downloadAttendanceTxt(
  courseName: string,
  roomCode: string,
  records: AttendanceRecord[],
): void {
  const now = Date.now();
  const lines = [
    'IDIOMAS CON ALEX — REGISTRO DE ASISTENCIA (AULA VIRTUAL ICA)',
    '============================================================',
    `Curso: ${courseName}`,
    `Código de aula: ${roomCode}`,
    `Fecha: ${formatDateSpanish(now)}`,
    `Total de registros: ${records.length}`,
    '',
    'Detalle de participantes:',
    '------------------------------------------------------------',
  ];

  for (const rec of records) {
    const endTime = rec.leftAt ?? now;
    const durationMin = Math.max(1, Math.round((endTime - rec.joinedAt) / 60000));
    const roleLabel = rec.role === 'host' ? 'Docente' : 'Estudiante';
    const exitLabel = rec.leftAt ? formatTimeShort(rec.leftAt) : 'En clase';
    lines.push(
      `- ${rec.name} (${roleLabel}) | Ingreso: ${formatTimeShort(rec.joinedAt)} | Salida: ${exitLabel} | Duración: ${durationMin} min`,
    );
  }

  const dateStamp = new Date().toISOString().slice(0, 10);
  const filename = `Asistencia_ICA_${sanitizeFileSlug(courseName)}_${dateStamp}.txt`;
  triggerBlobDownload(
    new Blob([`${lines.join('\n')}\n`], { type: 'text/plain;charset=utf-8;' }),
    filename,
  );
}
