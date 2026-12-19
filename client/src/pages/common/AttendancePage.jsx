import * as faceapi from '@vladmandic/face-api';
import {
  AlertCircle, CalendarDays, Camera, CheckCircle2, ChevronLeft, ChevronRight, Clock3, Crosshair,
  Fingerprint, MapPin, ShieldCheck, UserRoundCheck,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PageHeading } from '../../components/DashboardUi';
import api from '../../lib/api';

const MODEL_PATH = '/models';
const IST = 'Asia/Kolkata';

function currentIstMonth() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: IST, year: 'numeric', month: '2-digit' }).format(new Date());
}

function formatTime(value) {
  return value
    ? new Intl.DateTimeFormat('en-IN', { timeZone: IST, hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date(value))
    : '—';
}

function formatIstDateTime(value) {
  return value
    ? `${new Intl.DateTimeFormat('en-IN', {
      timeZone: IST,
      day: '2-digit',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    }).format(new Date(value))} IST`
    : '—';
}

function formatWorkingDuration(minutes) {
  return Number.isFinite(minutes) ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : '—';
}

function formatDistance(distance) {
  return Number.isFinite(distance) ? `${Math.round(distance)}m` : '—';
}

function mapDistance(latitudeA, longitudeA, latitudeB, longitudeB) {
  const radians = (degrees) => (degrees * Math.PI) / 180;
  const dLatitude = radians(latitudeB - latitudeA);
  const dLongitude = radians(longitudeB - longitudeA);
  const haversine = Math.sin(dLatitude / 2) ** 2 +
    Math.cos(radians(latitudeA)) * Math.cos(radians(latitudeB)) * Math.sin(dLongitude / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

function drawDetectionOverlay(canvas, video, box) {
  if (!canvas) return;
  const width = video?.clientWidth || canvas.clientWidth;
  const height = video?.clientHeight || canvas.clientHeight;
  if (!width || !height) return;
  const pixelRatio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
  const context = canvas.getContext('2d');
  if (!context) return;
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  context.clearRect(0, 0, width, height);
  if (!box || !video?.videoWidth || !video.videoHeight) return;
  const scale = Math.max(width / video.videoWidth, height / video.videoHeight);
  const offsetX = (width - video.videoWidth * scale) / 2;
  const offsetY = (height - video.videoHeight * scale) / 2;
  const x = box.x * scale + offsetX;
  const y = box.y * scale + offsetY;
  const boxWidth = box.width * scale;
  const boxHeight = box.height * scale;
  context.strokeStyle = 'rgba(74, 222, 128, 0.9)';
  context.lineWidth = 2;
  context.strokeRect(x, y, boxWidth, boxHeight);
  context.fillStyle = 'rgba(74, 222, 128, 0.95)';
  context.beginPath();
  context.arc(x + boxWidth - 4, y + 4, 3, 0, Math.PI * 2);
  context.fill();
}

function monthLabel(month) {
  const [year, monthNumber] = month.split('-').map(Number);
  return new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: IST })
    .format(new Date(Date.UTC(year, monthNumber - 1, 1, 12)));
}

function changeMonth(month, delta) {
  const [year, monthNumber] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, monthNumber - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function captureSnapshot(video) {
  if (!video || !video.videoWidth || !video.videoHeight) {
    throw new Error('Wait for the camera preview before capturing a face snapshot.');
  }
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 960 / video.videoWidth);
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Unable to capture an image from the camera.');
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.78);
}

function fetchAttendanceMonth(month) {
  return api.get('/attendance/my', { params: { month } });
}

export default function AttendancePage() {
  const videoRef = useRef(null);
  const overlayRef = useRef(null);
  const streamRef = useRef(null);
  const mountedRef = useRef(false);
  const livenessRef = useRef(false);
  const visibleFrameCountRef = useRef(0);
  const descriptorRef = useRef(null);
  const [models, setModels] = useState({ ready: false, error: '' });
  const [descriptorReady, setDescriptorReady] = useState(false);
  const [faceStatus, setFaceStatus] = useState(null);
  const [office, setOffice] = useState(null);
  const [todayData, setTodayData] = useState(null);
  const [attendance, setAttendance] = useState(null);
  const [selectedMonth, setSelectedMonth] = useState(currentIstMonth);
  const [pageError, setPageError] = useState('');
  const [cameraState, setCameraState] = useState({ state: 'idle', message: 'Camera permission has not been requested.' });
  const [cameraReady, setCameraReady] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const [faceDetected, setFaceDetected] = useState(false);
  const [detectedFaceCount, setDetectedFaceCount] = useState(0);
  const [liveBlink, setLiveBlink] = useState(false);
  const [faceMessage, setFaceMessage] = useState('Start the camera to detect your face.');
  const [gps, setGps] = useState(null);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState('');
  const [gpsMessage, setGpsMessage] = useState('Enable location access to check your distance from the office.');
  const [consent, setConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [attemptMessage, setAttemptMessage] = useState(null);
  const [verificationResult, setVerificationResult] = useState(null);
  const [failureSteps, setFailureSteps] = useState([]);
  const [confirmation, setConfirmation] = useState(null);

  const loadAttendance = useCallback(async () => {
    try {
      const { data } = await fetchAttendanceMonth(selectedMonth);
      setTodayData(data.today);
      setAttendance(data);
    } catch (error) {
      setPageError(error.response?.data?.error || 'Unable to load attendance history.');
    }
  }, [selectedMonth]);

  useEffect(() => {
    let active = true;
    Promise.all([api.get('/attendance/face/status'), api.get('/office')])
      .then(([faceResponse, officeResponse]) => {
        if (!active) return;
        setFaceStatus(faceResponse.data);
        setOffice(officeResponse.data);
      })
      .catch((error) => {
        if (active) setPageError(error.response?.data?.error || 'Unable to load attendance configuration.');
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    fetchAttendanceMonth(selectedMonth)
      .then(({ data }) => {
        if (!active) return;
        setPageError('');
        setTodayData(data.today);
        setAttendance(data);
      })
      .catch((error) => {
        if (active) setPageError(error.response?.data?.error || 'Unable to load attendance history.');
      });
    return () => { active = false; };
  }, [selectedMonth]);

  useEffect(() => {
    let active = true;
    Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_PATH),
      faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_PATH),
      faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_PATH),
    ])
      .then(() => { if (active) setModels({ ready: true, error: '' }); })
      .catch((error) => {
        if (active) setModels({
          ready: false,
          error: `Face models could not be loaded from ${MODEL_PATH}. Check the model files and reload.${error.message ? ` ${error.message}` : ''}`,
        });
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (streamRef.current) streamRef.current.getTracks().forEach((track) => track.stop());
    };
  }, []);

  useEffect(() => {
    if (!cameraReady || !videoReady || !models.ready) return undefined;
    let active = true;
    let detecting = false;
    async function detectFace() {
      const video = videoRef.current;
      if (!active || detecting || !video || video.readyState < 2 || video.videoWidth <= 0) return;
      detecting = true;
      try {
        const detections = await faceapi
          .detectAllFaces(video, new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.4 }))
          .withFaceLandmarks()
          .withFaceDescriptors();
        if (!active) return;
        setDetectedFaceCount(detections.length);
        if (detections.length === 0) {
          drawDetectionOverlay(overlayRef.current, video, null);
          descriptorRef.current = null;
          visibleFrameCountRef.current = 0;
          livenessRef.current = false;
          setLiveBlink(false);
          setDescriptorReady(false);
          setFaceDetected(false);
          setFaceMessage('No face detected — center your face in good light');
          return;
        }
        if (detections.length > 1) {
          drawDetectionOverlay(overlayRef.current, video, null);
          descriptorRef.current = null;
          visibleFrameCountRef.current = 0;
          livenessRef.current = false;
          setLiveBlink(false);
          setDescriptorReady(false);
          setFaceDetected(false);
          setFaceMessage('Multiple faces detected — ensure only you are in view');
          return;
        }
        const detection = detections[0];
        const descriptor = Array.from(detection.descriptor);
        if (descriptor.length !== 128 || !descriptor.every(Number.isFinite)) {
          drawDetectionOverlay(overlayRef.current, video, null);
          descriptorRef.current = null;
          setDetectedFaceCount(0);
          visibleFrameCountRef.current = 0;
          livenessRef.current = false;
          setLiveBlink(false);
          setDescriptorReady(false);
          setFaceDetected(false);
          setFaceMessage('Face detected, but a valid 128-value face descriptor could not be captured. Try again.');
          return;
        }
        drawDetectionOverlay(overlayRef.current, video, detection.detection.box);
        descriptorRef.current = descriptor;
        setDescriptorReady(true);
        setFaceDetected(true);
        setFaceMessage('Face detected • Ready to enroll');
        visibleFrameCountRef.current += 1;
        if (visibleFrameCountRef.current >= 2 && !livenessRef.current) {
          livenessRef.current = true;
          setLiveBlink(true);
        }
      } catch (error) {
        if (active) {
          drawDetectionOverlay(overlayRef.current, video, null);
          descriptorRef.current = null;
          setDetectedFaceCount(0);
          visibleFrameCountRef.current = 0;
          livenessRef.current = false;
          setLiveBlink(false);
          setDescriptorReady(false);
          setFaceDetected(false);
          setFaceMessage(error.message || 'Face detection failed. Restart the camera and try again.');
        }
      } finally {
        detecting = false;
      }
    }
    const timer = window.setInterval(detectFace, 400);
    detectFace();
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [cameraReady, models.ready, videoReady]);

  useEffect(() => {
    if (!cameraReady) return undefined;
    const markVideoReady = () => {
      const video = videoRef.current;
      if (video && video.readyState >= 2 && video.videoWidth > 0) setVideoReady(true);
    };
    const timer = window.setInterval(markVideoReady, 100);
    markVideoReady();
    return () => window.clearInterval(timer);
  }, [cameraReady]);

  const distanceFromOffice = useMemo(() => {
    if (!gps || !office?.isConfigured) return null;
    return mapDistance(gps.latitude, gps.longitude, office.latitude, office.longitude);
  }, [gps, office]);
  const gpsAccuracyPassed = Boolean(gps && gps.accuracy <= 50);
  const insideGeofence = Boolean(
    gpsAccuracyPassed &&
    distanceFromOffice !== null &&
    distanceFromOffice <= (office?.geofenceRadiusMeters ?? 50),
  );
  const nextAction = !todayData?.checkInTime ? 'CHECK_IN' : !todayData?.checkOutTime ? 'CHECK_OUT' : null;

  async function startCamera() {
    if (!models.ready) return;
    setCameraState({ state: 'loading', message: 'Starting camera...' });
    setFaceMessage('Starting camera...');
    setVideoReady(false);
    setCameraReady(false);
    descriptorRef.current = null;
    setDetectedFaceCount(0);
    visibleFrameCountRef.current = 0;
    setDescriptorReady(false);
    setFaceDetected(false);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraState({ state: 'error', message: 'Camera access is not available in this browser or context.' });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 720 } },
        audio: false,
      });
      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      } else {
        throw new Error('Camera preview is unavailable. Restart the camera and try again.');
      }
      setLiveBlink(false);
      livenessRef.current = false;
      setCameraReady(true);
      setCameraState({ state: 'ready', message: 'Starting camera...' });
    } catch (error) {
      if (streamRef.current) streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      const message = error.name === 'NotAllowedError'
        ? 'Camera permission was denied. Allow camera access and retry.'
        : error.name === 'NotFoundError'
          ? 'No camera was found on this device.'
          : 'Unable to start the camera. Check the device connection and retry.';
      setCameraReady(false);
      setCameraState({ state: 'error', message });
    }
  }

  function stopCamera() {
    if (streamRef.current) streamRef.current.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    descriptorRef.current = null;
    setDetectedFaceCount(0);
    visibleFrameCountRef.current = 0;
    setDescriptorReady(false);
    setVideoReady(false);
    livenessRef.current = false;
    setCameraReady(false);
    setFaceDetected(false);
    setLiveBlink(false);
    setFaceMessage('Start the camera to detect your face.');
    drawDetectionOverlay(overlayRef.current, videoRef.current, null);
    setCameraState({ state: 'idle', message: 'Camera preview stopped.' });
  }

  function requestGps() {
    setGps(null);
    setGpsError('');
    if (!navigator.geolocation) {
      setGpsError('Location services are not available in this browser.');
      return;
    }
    setGpsLoading(true);
    setGpsMessage('Checking your current location…');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (!mountedRef.current) return;
        setGps({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
        });
        setGpsMessage('Current location acquired.');
        setGpsLoading(false);
      },
      (error) => {
        if (!mountedRef.current) return;
        const message = error.code === error.PERMISSION_DENIED
          ? 'Location permission was denied. Allow location access in browser settings.'
          : error.code === error.POSITION_UNAVAILABLE
            ? 'Your current position is unavailable. Check location services.'
            : 'GPS lookup timed out. Retry in an open area.';
        setGpsError(message);
        setGpsMessage('');
        setGpsLoading(false);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  }

  async function enrollFace() {
    setAttemptMessage(null);
    setVerificationResult(null);
    if (!consent) {
      setAttemptMessage({ type: 'error', text: 'Please provide biometric consent before enrolling.' });
      return;
    }
    if (!descriptorRef.current || !descriptorReady || !faceDetected) {
      setAttemptMessage({ type: 'error', text: 'Keep your face in view until a valid face descriptor is captured.' });
      return;
    }
    setSubmitting(true);
    try {
      const snapshot = captureSnapshot(videoRef.current);
      const { data } = await api.post('/attendance/face/enroll', {
        consentGiven: true,
        descriptor: descriptorRef.current,
        snapshot,
      });
      setFaceStatus(data);
      setConsent(false);
      setAttemptMessage({ type: 'success', text: 'Face enrollment saved securely. You can now check in or out.' });
    } catch (error) {
      setAttemptMessage({ type: 'error', text: error.message || error.response?.data?.error || 'Unable to complete face enrollment.' });
    } finally {
      setSubmitting(false);
    }
  }

  async function submitAttendance() {
    if (!nextAction) return;
    setAttemptMessage(null);
    setVerificationResult(null);
    setFailureSteps([]);
    setConfirmation(null);
    if (!gps) {
      setFailureSteps(['location']);
      setAttemptMessage({ type: 'error', text: 'Enable GPS location before checking attendance.' });
      return;
    }
    if (!descriptorRef.current || !descriptorReady || !faceDetected || !liveBlink) {
      setFailureSteps(['face']);
      setAttemptMessage({ type: 'error', text: 'Keep your face visible for two consecutive frames to pass the live-presence check.' });
      return;
    }
    setSubmitting(true);
    try {
      const snapshot = captureSnapshot(videoRef.current);
      const { data } = await api.post(`/attendance/${nextAction === 'CHECK_IN' ? 'check-in' : 'check-out'}`, {
        latitude: gps.latitude,
        longitude: gps.longitude,
        accuracy: gps.accuracy,
        liveDescriptor: descriptorRef.current,
        faceCount: detectedFaceCount,
        livenessPassed: liveBlink,
        snapshot,
      });
      setVerificationResult(data.verification || null);
      const timestampField = nextAction === 'CHECK_IN' ? 'checkInTime' : 'checkOutTime';
      setConfirmation({
        action: nextAction,
        markedAt: data.attendance[timestampField],
        status: data.attendance.status,
        distanceMeters: data.verification?.distanceMeters,
        accuracyMeters: data.verification?.accuracyMeters,
        totalWorkingMinutes: data.attendance.totalWorkingMinutes,
        identityPrediction: data.verification,
      });
      setAttemptMessage(null);
      await loadAttendance();
    } catch (error) {
      const response = error.response?.data;
      const failedSteps = [];
      if (response?.verification?.facePassed === false) failedSteps.push('face');
      if (response?.verification?.gpsPassed === false) failedSteps.push('location');
      if (!failedSteps.length) failedSteps.push('attendance');
      setFailureSteps(failedSteps);
      setVerificationResult(response?.verification || (response?.predictionMessage
        ? {
          ...response,
          failureReason: response?.error || null,
        }
        : null));
      setAttemptMessage({
        type: 'error',
        text: response?.verification?.failureReason || response?.error || error.message || 'Attendance verification failed.',
      });
      await loadAttendance();
    } finally {
      setSubmitting(false);
    }
  }

  async function resetFaceEnrollment() {
    setSubmitting(true);
    setAttemptMessage(null);
    setFailureSteps([]);
    setVerificationResult(null);
    try {
      await api.delete('/attendance/face');
      setFaceStatus({ isEnrolled: false, consentGiven: false, consentAt: null });
      setAttemptMessage({ type: 'success', text: 'Face enrollment removed. Complete consent and enroll again when ready.' });
    } catch (error) {
      setAttemptMessage({ type: 'error', text: error.response?.data?.error || 'Unable to reset face enrollment.' });
    } finally {
      setSubmitting(false);
    }
  }

  const monthRows = useMemo(() => attendance?.monthlyHistory || [], [attendance]);
  const dailyRows = useMemo(() => new Map(monthRows.map((row) => [Number(row.dateString.slice(-2)), row])), [monthRows]);
  const calendarCells = useMemo(() => {
    const [year, monthNumber] = selectedMonth.split('-').map(Number);
    const firstWeekday = new Date(Date.UTC(year, monthNumber - 1, 1, 12)).getUTCDay();
    const dayCount = new Date(Date.UTC(year, monthNumber, 0, 12)).getUTCDate();
    return [
      ...Array(firstWeekday).fill(null),
      ...Array.from({ length: dayCount }, (_, index) => index + 1),
    ];
  }, [selectedMonth]);
  const faceStepState = failureSteps.includes('face')
    ? 'failed'
    : verificationResult
      ? verificationResult.facePassed ? 'complete' : 'failed'
      : faceDetected && liveBlink ? 'ready' : 'pending';
  const locationStepState = failureSteps.includes('location')
    ? 'failed'
    : verificationResult
      ? verificationResult.gpsPassed ? 'complete' : 'failed'
      : insideGeofence ? 'ready' : gps ? 'failed' : 'pending';
  const attendanceStepState = confirmation
    ? 'complete'
    : failureSteps.includes('attendance') ? 'failed' : 'pending';
  const verificationSteps = [
    {
      id: 'face',
      label: 'Face Verified',
      status: faceStepState,
      detail: verificationResult?.facePassed === true
        ? 'Live camera, liveness, and face match verified'
        : verificationResult?.facePassed === false
          ? 'Backend rejected the face match or live-presence check'
          : faceDetected && liveBlink
            ? 'Live camera and liveness ready; face match checked on submit'
            : faceMessage,
    },
    {
      id: 'location',
      label: 'Location Verified',
      status: locationStepState,
      detail: verificationResult?.gpsPassed === true
        ? `GPS accuracy ${verificationResult.accuracyMeters}m • distance ${formatDistance(verificationResult.distanceMeters)}`
        : verificationResult?.gpsPassed === false
          ? 'Backend rejected GPS accuracy or geofence verification'
          : insideGeofence
            ? 'GPS accuracy and configured geofence checks are ready'
            : gps
              ? !gpsAccuracyPassed
                ? `GPS accuracy ${gps.accuracy.toFixed(1)}m exceeds 50m`
                : `Outside the configured ${office?.geofenceRadiusMeters ?? 50}m geofence`
              : gpsMessage,
    },
    {
      id: 'attendance',
      label: 'Attendance Marked',
      status: attendanceStepState,
      detail: confirmation
        ? 'Saved to the attendance record'
        : failureSteps.includes('attendance')
          ? 'Could not save this attendance attempt'
          : 'Saved after verification succeeds',
    },
  ];

  return (
    <div className="dashboard-page-content common-page-content attendance-page">
      <PageHeading eyebrow="SMART HR 360 / ATTENDANCE" title="Attendance workspace" description="Secure face matching, live GPS geofencing, and your attendance history." action={<span className="stage-ready-pill"><ShieldCheck size={14} /> Strict verification</span>} />
      {pageError && <div className="attendance-feedback error" role="alert"><AlertCircle size={16} />{pageError}</div>}
      <div className={`face-model-status${models.error ? ' error' : models.ready ? ' ready' : ''}`} role={models.error ? 'alert' : 'status'}>
        {models.error ? <AlertCircle size={16} /> : models.ready ? <CheckCircle2 size={16} /> : <span className="loading-spinner" />}
        <span>{models.error || (models.ready ? 'Face models ready' : 'Loading face AI models...')}</span>
      </div>
      {faceStatus && !faceStatus.isEnrolled && <div className="attendance-enrollment-required" role="alert">
        <Fingerprint size={19} />
        <div><strong>Face enrollment required before attendance</strong><span>Enroll your face below before you can check in or check out.</span></div>
      </div>}
      <section className="attendance-step-card gps-status-step" aria-labelledby="gps-status-heading">
        <div className="attendance-step-heading"><span className="attendance-step-number"><MapPin size={16} /></span><div><h2 id="gps-status-heading">Live GPS &amp; Geofence Status</h2><p>Check your current position and distance from Virtual Tech Services in Ambattur, Chennai.</p></div></div>
        <div className="live-gps-card">
          <div className="live-gps-heading"><span><MapPin size={16} /></span><div><strong>Virtual Tech Services (Ambattur)</strong><small>{office?.address || 'Loading office address…'}</small></div></div>
          <div className={`live-distance-pill${insideGeofence ? ' inside' : distanceFromOffice !== null ? ' outside' : ''}`}>
            {distanceFromOffice === null
              ? (office && !office.isConfigured ? 'Office GPS geofence is not configured' : 'Check your location to calculate distance')
              : `${distanceFromOffice.toFixed(1)} m from Virtual Tech Services (Ambattur) • ${insideGeofence ? `Inside ${office.geofenceRadiusMeters}m` : `Outside ${office.geofenceRadiusMeters}m`}`}
          </div>
          <div className="gps-location-grid">
            <div><span>Latitude</span><strong>{gps ? gps.latitude.toFixed(7) : 'Not acquired'}</strong></div>
            <div><span>Longitude</span><strong>{gps ? gps.longitude.toFixed(7) : 'Not acquired'}</strong></div>
            <div><span>Accuracy (m)</span><strong className={gpsAccuracyPassed ? 'passed' : gps ? 'failed' : ''}>{gps ? gps.accuracy.toFixed(1) : 'Not acquired'}</strong></div>
            <div className="gps-distance-detail"><span>Distance from Virtual Tech Services (Ambattur)</span><strong>{distanceFromOffice === null ? office && !office.isConfigured ? 'Office coordinates not configured' : 'Not calculated' : `${distanceFromOffice.toFixed(1)} m`}</strong></div>
          </div>
          {gpsMessage && <small className="gps-request-message" role="status">{gpsMessage}</small>}
          {gpsError && <small className="gps-request-message gps-error" role="alert">{gpsError}</small>}
          <button className="secondary-button" type="button" onClick={requestGps} disabled={gpsLoading}>
            <Crosshair size={15} />{gpsLoading ? 'Checking location…' : 'Check My Location'}
          </button>
        </div>
      </section>

      {!faceStatus?.isEnrolled ? (
        <section className="attendance-step-card enrollment-step">
          <div className="attendance-step-heading"><span className="attendance-step-number">01</span><div><h2>Face enrollment & consent</h2><p>Enroll your face once to enable attendance verification.</p></div><Fingerprint size={19} /></div>
          <div className="enrollment-layout">
            <CameraPanel
              videoRef={videoRef}
              overlayRef={overlayRef}
              cameraState={cameraState}
              cameraReady={cameraReady}
              onVideoReady={() => {
                const video = videoRef.current;
                if (video && video.readyState >= 2 && video.videoWidth > 0) setVideoReady(true);
              }}
              faceDetected={faceDetected}
              faceMessage={faceMessage}
              liveBlink={liveBlink}
              modelsReady={models.ready}
              modelsError={models.error}
              startCamera={startCamera}
              stopCamera={stopCamera}
            />
            <div className="biometric-consent-card">
              <span className="consent-icon"><ShieldCheck size={19} /></span>
              <h3>Biometric consent</h3>
              <p>Your 128-value face template is encrypted before it is stored. The enrollment snapshot is stored privately on the server and is not publicly accessible. Face detection runs locally in your browser.</p>
              <label className="consent-checkbox"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} /><span>I consent to secure face enrollment for attendance verification.</span></label>
              <button className="primary-button" type="button" onClick={enrollFace} disabled={submitting || !models.ready || !cameraReady || !descriptorReady || !faceDetected || !consent}><UserRoundCheck size={16} />{submitting ? 'Enrolling…' : 'Enroll my face'}</button>
            </div>
          </div>
        </section>
      ) : (
        <section className="attendance-step-card verification-step">
          <div className="attendance-step-heading"><span className="attendance-step-number">02</span><div><h2>Live check-in / check-out</h2><p>Face match, two-frame live presence, and backend GPS geofence are required for every attempt.</p></div><span className="enrolled-pill"><CheckCircle2 size={13} /> Face enrolled</span></div>
          <div className="verification-live-grid">
            <CameraPanel
              videoRef={videoRef}
              overlayRef={overlayRef}
              cameraState={cameraState}
              cameraReady={cameraReady}
              onVideoReady={() => {
                const video = videoRef.current;
                if (video && video.readyState >= 2 && video.videoWidth > 0) setVideoReady(true);
              }}
              faceDetected={faceDetected}
              faceMessage={faceMessage}
              liveBlink={liveBlink}
              modelsReady={models.ready}
              modelsError={models.error}
              startCamera={startCamera}
              stopCamera={stopCamera}
            />
            <div className="attendance-check-panel">
              <div className="face-live-checks">
                <CheckLine label="Face detected" passed={faceDetected} />
                <CheckLine label="Live presence (2 frames)" passed={liveBlink} />
                <CheckLine label="GPS within strict geofence" passed={insideGeofence} />
              </div>
              <div className="today-attendance-summary">
                <div><span>Today</span><strong>{todayData?.status === 'NOT_RECORDED' ? 'Not checked in' : (todayData?.status || 'Loading…').replaceAll('_', ' ')}</strong></div>
                <div><span>Check-in</span><strong>{formatTime(todayData?.checkInTime)}</strong></div>
                <div><span>Check-out</span><strong>{formatTime(todayData?.checkOutTime)}</strong></div>
              </div>
              <div className="attendance-verification-steps" aria-label="Attendance verification steps">
                {verificationSteps.map((step, index) => (
                  <div className={`attendance-verification-step ${step.status}`} key={step.id}>
                    <span className="attendance-verification-step-icon" aria-hidden="true">
                      {step.status === 'complete'
                        ? <CheckCircle2 size={16} />
                        : step.status === 'failed'
                          ? <AlertCircle size={16} />
                          : index + 1}
                    </span>
                    <div>
                      <strong>{step.label}</strong>
                      <small>{step.detail}</small>
                    </div>
                  </div>
                ))}
                <IdentityPrediction prediction={verificationResult} />
              </div>
              {attemptMessage?.type === 'error' && failureSteps.length > 0 && <div className="attendance-step-failure" role="alert">
                <strong>Failed step{failureSteps.length > 1 ? 's' : ''}: {failureSteps.map((step) => verificationSteps.find((item) => item.id === step)?.label || step).join(', ')}</strong>
                <span>{verificationResult?.failureReason || attemptMessage.text}</span>
              </div>}
              <button className="primary-button attendance-submit-button" type="button" onClick={submitAttendance} disabled={!nextAction || submitting || !cameraReady || !faceDetected || !liveBlink || !gps}>
                <ShieldCheck size={16} />{submitting ? 'Verifying…' : nextAction === 'CHECK_IN' ? 'Verify & Check In' : nextAction === 'CHECK_OUT' ? 'Verify & Check Out' : 'Attendance complete'}
              </button>
              <button className="text-button reset-enrollment-button" type="button" onClick={resetFaceEnrollment} disabled={submitting}>Reset my face enrollment</button>
            </div>
          </div>
        </section>
      )}

      {confirmation && <section className="attendance-success-confirmation" role="status" aria-live="polite">
        <div className="attendance-success-heading">
          <span className="attendance-success-icon"><CheckCircle2 size={27} /></span>
          <div>
            <p>Verification complete</p>
            <h2>{confirmation.action === 'CHECK_OUT' ? 'Check-Out Recorded Successfully!' : 'Attendance Marked Successfully!'}</h2>
          </div>
        </div>
        <div className="attendance-success-details">
          <div><span>IST date &amp; time</span><strong>{formatIstDateTime(confirmation.markedAt)}</strong></div>
          <div><span>Status</span><StatusBadge status={confirmation.status} /></div>
          <div><span>Verified GPS distance</span><strong>{Number.isFinite(confirmation.distanceMeters) ? `${confirmation.distanceMeters.toFixed(1)} m from office` : 'Unavailable'}</strong></div>
          <div><span>GPS accuracy</span><strong>{Number.isFinite(confirmation.accuracyMeters) ? `${confirmation.accuracyMeters} m` : 'Unavailable'}</strong></div>
          {confirmation.action === 'CHECK_OUT' && <div><span>Working hours</span><strong>{formatWorkingDuration(confirmation.totalWorkingMinutes)}</strong></div>}
        </div>
        <IdentityPrediction prediction={confirmation.identityPrediction} />
        <button className="secondary-button attendance-success-dismiss" type="button" onClick={() => setConfirmation(null)}>Done</button>
      </section>}

      {attemptMessage && (attemptMessage.type !== 'error' || failureSteps.length === 0 || !faceStatus?.isEnrolled) && <div className={`attendance-feedback ${attemptMessage.type}`} role={attemptMessage.type === 'error' ? 'alert' : 'status'}>{attemptMessage.type === 'success' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}{attemptMessage.text}</div>}
      {verificationResult && <div className="attendance-verification-result" role="status">
        <div><span>GPS Distance</span><strong>{verificationResult.distanceMeters === null || verificationResult.distanceMeters === undefined ? 'Unavailable' : `${verificationResult.distanceMeters} m`}</strong></div>
        <div><span>GPS Accuracy</span><strong>{verificationResult.accuracyMeters === null || verificationResult.accuracyMeters === undefined ? 'Unavailable' : `${verificationResult.accuracyMeters} m`}</strong></div>
        <div><span>Face Match Score</span><strong>{verificationResult.faceMatchScore ?? 'Unavailable'}</strong></div>
        {!verificationResult.overallPassed && verificationResult.failureReason && <div className="verification-result-failure"><span>Failure Reason</span><strong>{verificationResult.failureReason}</strong></div>}
      </div>}

      <section className="attendance-step-card history-step">
        <div className="attendance-step-heading"><span className="attendance-step-number">03</span><div><h2>Attendance calendar & history</h2><p>Monthly status, verified working hours, and recorded verification attempts.</p></div><CalendarDays size={19} /></div>
        <div className="attendance-history-layout">
          <section className="attendance-calendar-panel" aria-label="Monthly attendance calendar">
            <div className="attendance-month-heading"><button className="employee-icon-button" type="button" onClick={() => setSelectedMonth((month) => changeMonth(month, -1))} aria-label="Previous month"><ChevronLeft size={17} /></button><div><strong>{monthLabel(selectedMonth)}</strong><small>{attendance?.monthlyWorkingHours || '0h 0m'} total working time</small></div><button className="employee-icon-button" type="button" onClick={() => setSelectedMonth((month) => changeMonth(month, 1))} aria-label="Next month"><ChevronRight size={17} /></button></div>
            <div className="attendance-calendar-grid calendar-weekdays">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => <span key={day}>{day}</span>)}</div>
            <div className="attendance-calendar-grid">
              {calendarCells.map((day, index) => {
                if (!day) return <span className="attendance-calendar-empty" key={`empty-${index}`} />;
                const row = dailyRows.get(day);
                const status = row?.status?.toLowerCase().replaceAll('_', '-') || '';
                return <div key={day} className={`attendance-calendar-day${status ? ` status-${status}` : ''}${row?.earlyDepartureNote ? ' has-note' : ''}`} title={row ? `${row.status.replaceAll('_', ' ')} · ${row.workingHours}` : `No attendance recorded for day ${day}`}><span>{day}</span>{row && <i />}</div>;
              })}
            </div>
            <div className="attendance-calendar-legend">{[
              ['present', 'Present'], ['late', 'Late'], ['half-day', 'Half-day'], ['on-leave', 'Leave'], ['absent', 'Absent'],
            ].map(([status, label]) => <span key={status}><i className={`legend-${status}`} />{label}</span>)}</div>
          </section>
          <section className="attendance-history-panel">
            <div className="attendance-table-heading"><div><h3>Attendance history</h3><p>{monthRows.length} recorded {monthRows.length === 1 ? 'day' : 'days'}</p></div><Clock3 size={17} /></div>
            <div className="attendance-table-wrap">
              <table className="attendance-history-table">
                <thead><tr><th>Date</th><th>Check-in</th><th>Check-out</th><th>Working hours</th><th>Distance</th><th>Status</th></tr></thead>
                <tbody>{monthRows.length ? monthRows.slice().reverse().map((row) => <tr key={row.id}><td>{row.dateString}</td><td>{formatTime(row.checkInTime)}</td><td>{formatTime(row.checkOutTime)}</td><td>{row.workingHours}</td><td>{formatDistance(row.distanceMeters)}</td><td><StatusBadge status={row.status} /></td></tr>) : <tr><td className="attendance-table-empty" colSpan="6">No attendance records for this month.</td></tr>}</tbody>
              </table>
            </div>
            {monthRows.some((row) => row.earlyDepartureNote) && <div className="early-departure-notes"><strong>Early departure notes</strong>{monthRows.filter((row) => row.earlyDepartureNote).map((row) => <p key={row.id}>{row.dateString}: {row.earlyDepartureNote}</p>)}</div>}
            <div className="verification-log-list">
              <div className="attendance-table-heading"><div><h3>Verification logs</h3><p>GPS, face match, and liveness results from the server</p></div><ShieldCheck size={16} /></div>
              {attendance?.verificationLogs?.length ? attendance.verificationLogs.slice().reverse().map((log) => <article className={`verification-log-row${log.overallPassed ? ' passed' : ' failed'}`} key={log.id}><span className="verification-log-result">{log.overallPassed ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}</span><div><strong>{log.type.replaceAll('_', ' ')} · {formatTime(log.verifiedAt)}</strong><small>{log.dateString} · {formatDistance(log.distanceMeters)} · accuracy {formatDistance(log.accuracyMeters)} · face distance {Number.isFinite(log.faceMatchScore) ? log.faceMatchScore.toFixed(3) : '—'}</small>{log.failureReason && <small className="verification-failure-reason">{log.failureReason}</small>}</div></article>) : <p className="verification-log-empty">No verification attempts recorded for this month.</p>}
            </div>
          </section>
        </div>
      </section>
    </div>
  );
}

function CameraPanel({ videoRef, overlayRef, cameraState, cameraReady, onVideoReady, faceDetected, faceMessage, liveBlink, modelsReady, modelsError, startCamera, stopCamera }) {
  return (
    <div className="attendance-camera-panel">
      <div className={`camera-preview attendance-camera-preview${cameraReady ? ' has-stream' : ''}`}>
        <video ref={videoRef} autoPlay muted playsInline onLoadedData={onVideoReady} onCanPlay={onVideoReady} onPlay={onVideoReady} aria-label="Live face verification camera" />
        <canvas ref={overlayRef} className="attendance-face-overlay" aria-hidden="true" />
        {!cameraReady && <div className="camera-placeholder"><span><Camera size={24} /></span><strong>Live face camera</strong><small>Face detection uses this device's camera</small></div>}
        {cameraReady && <span className="camera-live-badge"><i /> Live preview</span>}
        {cameraReady && <span className={`face-detected-badge${faceDetected ? ' detected' : ''}`}>{faceDetected ? <CheckCircle2 size={13} /> : <AlertCircle size={13} />}{faceDetected ? liveBlink ? 'Live check passed' : 'Face detected • Ready to enroll' : faceMessage}</span>}
      </div>
      <div className="attendance-face-status"><StatusIcon state={faceDetected ? 'ready' : cameraState.state} /><span>{modelsError || (modelsReady ? faceMessage : 'Loading face AI models...')}</span></div>
      {cameraState.state === 'error' && <p className="attendance-inline-error">{cameraState.message}</p>}
      <button className="secondary-button device-action-button" type="button" onClick={cameraReady ? stopCamera : startCamera} disabled={!modelsReady || cameraState.state === 'loading'}><Camera size={15} />{modelsError ? 'Face models unavailable' : !modelsReady ? 'Loading face AI models...' : cameraReady ? 'Stop camera' : 'Start face camera'}</button>
    </div>
  );
}

function CheckLine({ label, passed }) {
  return <div className="attendance-check-line"><span>{label}</span><strong className={passed ? 'passed' : ''}>{passed ? 'Passed' : 'Required'}{passed && <CheckCircle2 size={13} />}</strong></div>;
}

function IdentityPrediction({ prediction }) {
  const known = Boolean(prediction?.predictionMessage);
  const passed = prediction?.facePassed === true;
  return (
    <div className={`attendance-identity-prediction${known ? passed ? ' passed' : ' failed' : ''}`} role={known && !passed ? 'alert' : 'status'}>
      <span className="attendance-identity-icon">{known && passed ? <CheckCircle2 size={16} /> : <Fingerprint size={16} />}</span>
      <div>
        <strong>{known ? prediction.predictionMessage : 'Identity prediction appears after server verification.'}</strong>
        {known && <small>
          {prediction.matchedUserName}{prediction.matchedEmployeeId ? ` · ${prediction.matchedEmployeeId}` : ''}
          {Number.isFinite(prediction.faceDistance) ? ` · Distance ${prediction.faceDistance.toFixed(3)}` : ''}
          {Number.isFinite(prediction.confidencePercent) ? ` · ${prediction.confidencePercent}% match confidence` : ''}
        </small>}
      </div>
      {known && Number.isFinite(prediction.confidencePercent) && <span className="attendance-identity-confidence">{prediction.confidencePercent}%</span>}
    </div>
  );
}

function StatusBadge({ status }) {
  return <span className={`attendance-status-badge status-${status.toLowerCase().replaceAll('_', '-')}`}>{status.replaceAll('_', ' ')}</span>;
}

function StatusIcon({ state }) {
  if (state === 'ready') return <CheckCircle2 className="device-status-icon is-ready" size={15} />;
  if (state === 'error') return <AlertCircle className="device-status-icon is-error" size={15} />;
  if (state === 'loading') return <span className="status-pulse" />;
  return <span className="device-status-icon is-idle" />;
}
