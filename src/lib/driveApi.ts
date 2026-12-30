export class DriveApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'DriveApiError';
    this.status = status;
  }
}

export interface DrivePdfFile {
  id: string;
  name: string;
  size: number;
  modifiedTime: string;
  webViewLink?: string;
}

const DRIVE_BASE = 'https://www.googleapis.com/drive/v3';

export async function listDrivePdfFiles(
  token: string,
  searchQuery = ''
): Promise<DrivePdfFile[]> {
  const escaped = searchQuery.trim().replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const qParts = ["mimeType='application/pdf'", 'trashed=false'];
  if (escaped) {
    qParts.push(`name contains '${escaped}'`);
  }

  const params = new URLSearchParams({
    q: qParts.join(' and '),
    pageSize: '50',
    orderBy: 'modifiedTime desc',
    fields: 'files(id,name,size,modifiedTime,webViewLink)',
    includeItemsFromAllDrives: 'true',
    supportsAllDrives: 'true',
  });

  const res = await fetch(`${DRIVE_BASE}/files?${params.toString()}`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (!res.ok) {
    let errMsg = `Gagal memuat daftar file dari Google Drive (${res.status})`;
    try {
      const body = await res.json();
      if (body?.error?.message) {
        errMsg = body.error.message;
      }
    } catch {
      // ignore json parse error
    }
    throw new DriveApiError(errMsg, res.status);
  }

  const data = (await res.json()) as {
    files?: Array<{
      id: string;
      name: string;
      size?: string;
      modifiedTime?: string;
      webViewLink?: string;
    }>;
  };

  return (data.files || []).map((f) => ({
    id: f.id,
    name: f.name,
    size: Number(f.size) || 0,
    modifiedTime: f.modifiedTime || '',
    webViewLink: f.webViewLink,
  }));
}

export async function downloadDrivePdfAsBase64(
  token: string,
  fileId: string
): Promise<string> {
  const res = await fetch(
    `${DRIVE_BASE}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    }
  );

  if (!res.ok) {
    let errMsg = `Gagal mengunduh file PDF dari Google Drive (${res.status})`;
    try {
      const body = await res.json();
      if (body?.error?.message) {
        errMsg = body.error.message;
      }
    } catch {
      // ignore json parse error
    }
    throw new DriveApiError(errMsg, res.status);
  }

  const blob = await res.blob();
  if (blob.size > 15 * 1024 * 1024) {
    throw new DriveApiError('Ukuran file PDF melebihi batas maksimal 15 MB.', 413);
  }

  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca isi PDF dari Google Drive.'));
    reader.readAsDataURL(blob);
  });
}

export function formatDriveFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '-';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
