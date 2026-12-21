import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, RotateCcw, X } from 'lucide-react';
import { Feedback } from './ui';

export function CameraCapture({ disabled, onCapture,startLabel='Buka kamera' }: { disabled?: boolean; onCapture: (photo: Blob | null) => void;startLabel?:string }) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const generation = useRef(0);
  const [mode, setMode] = useState<'idle' | 'opening' | 'live' | 'capturing'>('idle');
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');

  const stop = useCallback(() => {
    generation.current++;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
  }, []);

  useEffect(() => {
    function onVisibilityChange() {
      if (document.hidden) { stop(); setMode('idle'); }
    }
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => { document.removeEventListener('visibilitychange', onVisibilityChange); stop(); };
  }, [stop]);

  useEffect(() => {
    if (!photo) return;
    const preview = URL.createObjectURL(photo);
    setUrl(preview);
    return () => URL.revokeObjectURL(preview);
  }, [photo]);

  async function open() {
    stop(); setPhoto(null); setUrl(''); onCapture(null); setError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setMode('idle'); setError('Kamera membutuhkan browser yang mendukung dan halaman HTTPS atau localhost.'); return;
    }
    const id = generation.current;
    setMode('opening');
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: false, video: {
        facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 },
      } });
      if (generation.current !== id || !video.current) { media.getTracks().forEach((track) => track.stop()); return; }
      stream.current = media;
      video.current.srcObject = media;
      await video.current.play();
      if (generation.current === id) setMode('live');
    } catch (error) {
      if (generation.current !== id) return;
      stop(); setMode('idle');
      setError(error instanceof DOMException && error.name === 'NotAllowedError'
        ? 'Izin kamera ditolak. Izinkan kamera dari pengaturan situs, lalu coba lagi.'
        : 'Kamera tidak bisa dibuka. Pastikan kamera tersedia dan tidak dipakai aplikasi lain.');
    }
  }

  function capture() {
    const element = video.current;
    if (!element?.videoWidth || !element.videoHeight) { setError('Kamera belum siap. Coba lagi sebentar.'); return; }
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1600 / Math.max(element.videoWidth, element.videoHeight));
    canvas.width = Math.max(1, Math.round(element.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(element.videoHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) { setError('Foto tidak bisa diproses di browser ini.'); return; }
    context.drawImage(element, 0, 0, canvas.width, canvas.height);
    stop(); setMode('capturing'); setError('');
    const id = generation.current;
    canvas.toBlob((blob) => {
      if (generation.current !== id) return;
      setMode('idle');
      if (!blob?.size || blob.size > 5 * 1024 * 1024) { setError('Foto tidak berhasil disimpan. Ambil ulang foto.'); return; }
      setPhoto(blob); onCapture(blob);
    }, 'image/jpeg', 0.85);
  }

  return <div className="camera">
    {error && <Feedback>{error}</Feedback>}
    <div className="camera-stage" hidden={mode==='idle'&&!photo}>
      <video ref={video} autoPlay playsInline muted hidden={mode !== 'live'} aria-label="Pratinjau kamera" />
      {photo && url ? <img src={url} alt="Pratinjau foto absensi" /> : mode !== 'live' && <div><Camera size={32} /><span>{mode === 'opening' ? 'Menunggu kamera…' : mode === 'capturing' ? 'Memproses foto…' : 'Pratinjau foto'}</span></div>}
    </div>
    <p className="muted camera-guide" role="status">{photo?'Periksa foto sebelum mengirim.':mode==='live'?'Posisikan wajah di dalam frame, lalu ambil foto.':mode==='opening'?'Izinkan akses kamera jika diminta browser.':'Siapkan kamera untuk mengambil foto kehadiran.'}</p>
    <div className="camera-actions">
      {mode === 'live' && <button className="button primary" disabled={disabled} onClick={capture}><Camera size={17} /> Ambil foto</button>}
      {(mode === 'opening' || mode === 'live') && <button className="button secondary" onClick={() => { stop(); setMode('idle'); }}><X size={17} /> Tutup kamera</button>}
      {mode === 'idle' && <button className={`button ${photo?'secondary':'primary'}`} disabled={disabled} onClick={() => void open()}>{photo ? <RotateCcw size={17} /> : <Camera size={17} />}{photo ? 'Ambil ulang' : startLabel}</button>}
    </div>
  </div>;
}
