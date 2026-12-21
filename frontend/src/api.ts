export type Role = 'HR_ADMIN' | 'EMPLOYEE';
export type User = { id: string; email: string; role: Role; employeeId: string | null; mustChangePassword?:boolean };
export type Login = { accessToken: string; expiresIn: number; user: User };
export type Page<T> = { items: T[]; total: number; page: number; limit: number };
export type EmployeeProfile = { fullName: string; department: string; position: string; joinedAt: string };
export type Employee = EmployeeProfile & {
  id: string; email: string; employeeNumber: string; departmentId:string; positionId:string; employmentStatus: 'PENDING' | 'ACTIVE' | 'INACTIVE';
};
export type AttendanceStatus = 'NOT_CHECKED_IN' | 'CHECKED_IN' | 'COMPLETED' | 'INCOMPLETE';
export type EvidenceEvent = 'check-in' | 'check-out';
export type Schedule = {checkIn:string;checkOut:string};
export type Attendance = {
  id: string; employeeId: string; employeeNumber: string; employeeName: string; department: string;
  checkInAt: string; checkOutAt: string | null; hasCheckInEvidence: boolean; hasCheckOutEvidence: boolean;
  lateSeconds?:number|null;
};
export type AttendanceRecord = Attendance & { businessDate: string; timezone: string; status: AttendanceStatus; schedule?:Schedule|null };
export type Today = { businessDate: string; timezone: string; status: AttendanceStatus; attendance: Attendance | null; schedule?:Schedule|null; countdownCheckOut?: string|null };

export function duration(seconds:number) {
  const hours=Math.floor(seconds/3600),minutes=Math.floor(seconds%3600/60),rest=seconds%60;
  return [hours&&`${hours} jam`,minutes&&`${minutes} menit`,rest&&`${rest} detik`].filter(Boolean).join(' ')||'0 detik';
}

const messages: Record<string, string> = {
  INVALID_CREDENTIALS: 'Email atau password tidak sesuai.',
  INVALID_CURRENT_PASSWORD: 'Password saat ini tidak sesuai.',
  UNAUTHENTICATED: 'Sesi sudah berakhir. Silakan masuk lagi.',
  FORBIDDEN: 'Akun ini tidak memiliki akses.',
  VALIDATION_ERROR: 'Periksa kembali data yang dimasukkan.',
  SERVICE_UNAVAILABLE: 'Layanan sedang tidak tersedia. Coba lagi sebentar.',
  EMPLOYEE_NUMBER_EXISTS: 'Nomor karyawan sudah digunakan.',
  EMAIL_EXISTS: 'Alamat email sudah digunakan.',
  EMPLOYEE_INACTIVE: 'Karyawan sudah nonaktif.',
  PROVISIONING_INCOMPLETE: 'Periksa status profil di direktori. Untuk profil menunggu, gunakan Aktifkan akun; jika sudah aktif, gunakan Reset password.',
  INVALID_ASSIGNMENT:'Pilih departemen aktif dan jabatan aktif di departemen tersebut.',
  MASTER_CONFLICT:'Nama sudah digunakan. Gunakan nama lain.',
  INVALID_TRANSITION:'Status karyawan berubah. Muat ulang profil sebelum melanjutkan.',
  DEACTIVATION_INCOMPLETE: 'Profil sudah nonaktif, tetapi penutupan sesi belum dikonfirmasi. Ulangi nonaktifkan untuk menyelesaikannya.',
  ATTENDANCE_NOT_FOUND: 'Data absensi tidak ditemukan.',
  EVIDENCE_NOT_FOUND: 'Foto tidak ditemukan.',
  ALREADY_CHECKED_IN: 'Anda sudah check-in hari ini.',
  ALREADY_CHECKED_OUT: 'Anda sudah check-out hari ini.',
  CHECK_IN_REQUIRED: 'Check-in dulu sebelum check-out.',
  PHOTO_MUST_BE_DISTINCT: 'Ambil foto baru yang berbeda untuk check-out.',
  PHOTO_REQUIRED: 'Ambil foto sebelum mengirim absensi.',
  PHOTO_TOO_LARGE: 'Ukuran foto maksimal 5 MiB.',
  UNSUPPORTED_IMAGE: 'Foto harus berupa JPEG atau PNG yang valid.',
  EMPLOYEE_NOT_ELIGIBLE: 'Hanya karyawan aktif yang dapat melakukan absensi.',
};

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(messages[code] ?? message);
  }
}

type Options = { method?: string; body?: unknown; signal?: AbortSignal; binary?: boolean };
export type RequestApi = <T>(path: string, options?: Options) => Promise<T>;
const base = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/$/, '');

export async function request<T>(path: string, options: Options = {}, token?: string): Promise<T> {
  const { method, body, signal, binary } = options;
  const multipart = body instanceof FormData;
  let response: Response;
  try {
    response = await fetch(`${base}${path}`, {
      method, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20_000)]) : AbortSignal.timeout(20_000),
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined && !multipart ? { 'Content-Type': 'application/json' } : {}) },
      body: multipart ? body : body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError(0, 'NETWORK_ERROR', 'Tidak dapat menghubungi server. Periksa koneksi, lalu coba lagi.');
  }
  if (!response.ok) {
    const data: { code?: string; message?: string } = await response.json().catch(() => ({}));
    throw new ApiError(response.status, data.code ?? '', typeof data.message === 'string' ? data.message : `Permintaan gagal (${response.status}).`);
  }
  if (response.status === 204) return undefined as T;
  if (binary) {
    if (!response.headers.get('content-type')?.startsWith('image/')) throw new ApiError(502, '', 'Respons foto tidak valid.');
    return await response.blob() as T;
  }
  return await response.json() as T;
}

export function query(values: Record<string, string | number | undefined>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) if (value !== undefined && value !== '') params.set(key, String(value));
  return `?${params}`;
}

export function displayDate(value: string) {
  return new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${value}T00:00:00Z`));
}

export function displayTime(value: string | null) {
  return value ? `${new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }).format(new Date(value))} WIB` : '—';
}
