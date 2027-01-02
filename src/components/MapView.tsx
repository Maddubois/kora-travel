import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ExternalLink, MapPin, Plus, Search, Trash2, X } from 'lucide-react';
import type { MapPoint, MapPointType, Trip } from '../types/trip';
import { uid } from '../types/trip';
import { appleMapsUrl, estimateTravelTime, mapsCoordsUrl, mapsSearchUrl, searchPlaces } from '../services/geocoding';
import { useI18n } from '../i18n/useI18n';

interface MapViewProps {
  trip: Trip;
  editMode: boolean;
  onUpdatePoints: (points: MapPoint[]) => void;
}

const PIN_COLORS: Record<MapPointType, string> = {
  base: '#e06236',
  stop: '#14665c',
  backup: '#6b46c1',
};

function isValidCoord(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    !(lat === 0 && lng === 0)
  );
}

export function MapView({ trip, editMode, onUpdatePoints }: MapViewProps) {
  const { t, lang } = useI18n();
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const editModeRef = useRef(editMode);
  editModeRef.current = editMode;

  const [activeDay, setActiveDay] = useState<string>('all');
  const [selectedPoint, setSelectedPoint] = useState<MapPoint | null>(trip.mapPoints[0] ?? null);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [pinDraft, setPinDraft] = useState({
    name: '',
    type: 'stop' as MapPointType,
    dayId: '',
    description: '',
    lat: String(trip.bases[0]?.lat ?? 32.7),
    lng: String(trip.bases[0]?.lng ?? -17.0),
  });
  const [geoQuery, setGeoQuery] = useState('');
  const [geoResults, setGeoResults] = useState<Array<{ name: string; displayName: string; lat: number; lng: number }>>([]);

  useEffect(() => {
    setSelectedPoint(trip.mapPoints[0] ?? null);
    setActiveDay('all');
  }, [trip.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Initialize Leaflet map lazily once container exists
  useEffect(() => {
    const container = mapElRef.current;
    if (!container || mapRef.current) return;

    const validBase = trip.bases.find((b) => isValidCoord(b.lat, b.lng));
    const validPt = trip.mapPoints.find((p) => isValidCoord(p.lat, p.lng));
    const initialCenter: [number, number] = validBase
      ? [validBase.lat, validBase.lng]
      : validPt
        ? [validPt.lat, validPt.lng]
        : [46.2, 2.2];

    const map = L.map(container, { scrollWheelZoom: true }).setView(initialCenter, 10);

    const topoLayer = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 18, attribution: 'Tiles &copy; Esri' },
    );
    const osmLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    });
    const satLayer = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 18, attribution: 'Tiles &copy; Esri' },
    );

    topoLayer.addTo(map);
    L.control
      .layers(
        {
          [t('layerTopo')]: topoLayer,
          [t('layerOsm')]: osmLayer,
          [t('layerSat')]: satLayer,
        },
        undefined,
        { position: 'topright' },
      )
      .addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (!editModeRef.current) return;
      setPinDraft((prev) => ({
        ...prev,
        lat: e.latlng.lat.toFixed(5),
        lng: e.latlng.lng.toFixed(5),
      }));
      setAddModalOpen(true);
    });

    const ro = new ResizeObserver(() => {
      map.invalidateSize(false);
    });
    ro.observe(container);

    const timer = window.setTimeout(() => map.invalidateSize(true), 120);

    return () => {
      window.clearTimeout(timer);
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
    // Re-init only if trip id changes completely
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip.id]);

  // Render markers and active route polyline
  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const byId = new Map(trip.mapPoints.map((p) => [p.id, p]));
    const routeIds = activeDay !== 'all' ? (trip.dayRoutes[activeDay] ?? []) : [];

    // Polyline for selected day
    if (routeIds.length >= 2) {
      const coords = routeIds
        .map((id) => byId.get(id))
        .filter((p): p is MapPoint => Boolean(p && isValidCoord(p.lat, p.lng)))
        .map((p) => [p.lat, p.lng] as [number, number]);
      if (coords.length >= 2) {
        L.polyline(coords, {
          color: '#14665c',
          weight: 3.5,
          opacity: 0.85,
          dashArray: '8 7',
        }).addTo(group);
      }
    }

    const visiblePoints = (
      activeDay === 'all'
        ? trip.mapPoints
        : trip.mapPoints.filter(
            (p) => p.type === 'base' || p.dayId === activeDay || routeIds.includes(p.id),
          )
    ).filter((p) => isValidCoord(p.lat, p.lng));

    const bounds: [number, number][] = [];

    for (const pt of visiblePoints) {
      bounds.push([pt.lat, pt.lng]);
      const isBase = pt.type === 'base';
      const marker = L.circleMarker([pt.lat, pt.lng], {
        radius: isBase ? 10 : 8,
        fillColor: PIN_COLORS[pt.type],
        color: '#ffffff',
        weight: 2.5,
        fillOpacity: 0.95,
      });

      const tipEl = document.createElement('span');
      tipEl.textContent = pt.name;
      marker.bindTooltip(tipEl, { direction: 'top', offset: [0, -8] });
      marker.on('click', () => {
        setSelectedPoint(pt);
      });
      marker.addTo(group);
    }

    if (bounds.length >= 2) {
      map.fitBounds(L.latLngBounds(bounds).pad(0.18), { maxZoom: 13 });
    } else if (bounds.length === 1) {
      map.setView(bounds[0], 11);
    }
  }, [activeDay, trip.mapPoints, trip.dayRoutes]);

  const handleGeoSearch = async () => {
    const res = await searchPlaces(`${geoQuery} ${trip.destination}`, lang);
    setGeoResults(res);
  };

  const handleAddPoint = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedLat = Number(pinDraft.lat);
    const parsedLng = Number(pinDraft.lng);
    if (!pinDraft.name.trim() || !isValidCoord(parsedLat, parsedLng)) return;
    const travelTimes: Record<string, string> = {};
    for (const b of trip.bases) {
      travelTimes[b.id] = estimateTravelTime(b.lat, b.lng, parsedLat, parsedLng, trip.transportMode, lang);
    }
    const nextPt: MapPoint = {
      id: uid('pt'),
      name: pinDraft.name.trim(),
      type: pinDraft.type,
      dayId: pinDraft.dayId || undefined,
      lat: parsedLat,
      lng: parsedLng,
      description: pinDraft.description.trim(),
      mapsQuery: `${pinDraft.name.trim()} ${trip.destination}`,
      travelTimes,
    };
    onUpdatePoints([...trip.mapPoints, nextPt]);
    setSelectedPoint(nextPt);
    setPinDraft({ name: '', type: 'stop', dayId: '', description: '', lat: pinDraft.lat, lng: pinDraft.lng });
    setAddModalOpen(false);
  };

  const travelTimeForBase = (pt: MapPoint, baseId: string, baseLat: number, baseLng: number) => {
    if (pt.travelTimes?.[baseId]) return pt.travelTimes[baseId];
    return estimateTravelTime(baseLat, baseLng, pt.lat, pt.lng, trip.transportMode, lang);
  };

  return (
    <div className="stack-md animate-in">
      <div className="card card-pad stack-md">
        <div className="flex-between flex-wrap">
          <div>
            <h2 className="section-title">{t('mapTitle')}</h2>
            <p className="text-sm text-muted">{t('mapSub')}</p>
          </div>
          {editMode && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setAddModalOpen(true)}>
              <Plus size={14} />
              {t('addMapPoint')}
            </button>
          )}
        </div>

        <div className="map-legend">
          <span>
            <span className="legend-dot" style={{ background: PIN_COLORS.base }} />
            {t('legendBase')}
          </span>
          <span>
            <span className="legend-dot" style={{ background: PIN_COLORS.stop }} />
            {t('legendStop')}
          </span>
          <span>
            <span className="legend-dot" style={{ background: PIN_COLORS.backup }} />
            {t('legendBackup')}
          </span>
        </div>

        {/* Day filter pills */}
        <div className="flex-row hide-scrollbar" style={{ overflowX: 'auto', paddingBottom: 2 }}>
          <button
            type="button"
            className={`chip ${activeDay === 'all' ? 'active' : ''}`}
            onClick={() => setActiveDay('all')}
          >
            {t('fullTrip')}
          </button>
          {trip.days.map((d) => (
            <button
              key={d.id}
              type="button"
              className={`chip ${activeDay === d.id ? 'active' : ''}`}
              onClick={() => setActiveDay(d.id)}
            >
              {d.shortLabel}
            </button>
          ))}
        </div>

        <div className="map-layout">
          <div className="stack-xs">
            <div ref={mapElRef} id="kora-leaflet-map" className="map-frame" />
            {editMode && <p className="text-xs text-muted">{t('clickMapHint')}</p>}
          </div>

          <aside className="map-inspector">
            {selectedPoint ? (
              <>
                <div className="flex-between flex-wrap">
                  <span
                    className="badge"
                    style={{
                      background: `${PIN_COLORS[selectedPoint.type]}1f`,
                      color: PIN_COLORS[selectedPoint.type],
                    }}
                  >
                    {selectedPoint.type === 'base'
                      ? t('legendBase')
                      : selectedPoint.type === 'backup'
                        ? t('legendBackup')
                        : t('legendStop')}
                  </span>
                  {editMode && selectedPoint.type !== 'base' && (
                    <button
                      type="button"
                      className="btn-icon btn-icon-sm"
                      style={{ color: 'var(--danger)' }}
                      onClick={() => {
                        const next = trip.mapPoints.filter((p) => p.id !== selectedPoint.id);
                        onUpdatePoints(next);
                        setSelectedPoint(next[0] ?? null);
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
                <h3 className="text-lg">{selectedPoint.name}</h3>
                {selectedPoint.description && (
                  <p className="text-sm text-secondary">{selectedPoint.description}</p>
                )}

                {trip.bases.length > 0 && (
                  <div className="stack-xs" style={{ paddingTop: 8, borderTop: '1px solid var(--border)' }}>
                    {trip.bases.map((b) => (
                      <div key={b.id} className="flex-between text-sm">
                        <span className="text-muted">{t('fromBase', { name: b.name })}</span>
                        <strong>{travelTimeForBase(selectedPoint, b.id, b.lat, b.lng)}</strong>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex-row flex-wrap" style={{ paddingTop: 6 }}>
                  <a
                    href={selectedPoint.mapsQuery ? mapsSearchUrl(selectedPoint.mapsQuery) : mapsCoordsUrl(selectedPoint.lat, selectedPoint.lng)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-primary btn-sm"
                  >
                    <MapPin size={13} />
                    {t('openGoogleMaps')}
                  </a>
                  <a
                    href={appleMapsUrl(selectedPoint.lat, selectedPoint.lng, selectedPoint.name)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-secondary btn-sm"
                  >
                    <ExternalLink size={13} />
                    {t('openAppleMaps')}
                  </a>
                </div>
              </>
            ) : (
              <div className="stack-xs">
                <h3 className="text-base">{t('selectPoint')}</h3>
                <p className="text-sm text-muted">{t('selectPointHint')}</p>
              </div>
            )}
          </aside>
        </div>
      </div>

      {/* Multi-base Travel Time Matrix */}
      {trip.bases.length > 0 && trip.mapPoints.length > 0 && (
        <div className="card card-pad stack-sm">
          <div>
            <h3 className="text-lg">{t('matrixTitle')}</h3>
            <p className="text-xs text-muted">{t('matrixSub')}</p>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t('placeColumn')}</th>
                  {trip.bases.map((b) => (
                    <th key={b.id}>{t('fromBase', { name: b.name })}</th>
                  ))}
                  <th />
                </tr>
              </thead>
              <tbody>
                {trip.mapPoints.map((pt) => (
                  <tr key={pt.id}>
                    <td className="font-semibold">
                      <span className="legend-dot" style={{ background: PIN_COLORS[pt.type] }} />
                      {pt.name}
                    </td>
                    {trip.bases.map((b) => (
                      <td key={b.id}>{travelTimeForBase(pt, b.id, b.lat, b.lng)}</td>
                    ))}
                    <td style={{ textAlign: 'right' }}>
                      <a
                        href={mapsCoordsUrl(pt.lat, pt.lng, pt.name)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary text-xs font-semibold"
                      >
                        GPS ↗
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add Map Point Modal */}
      {addModalOpen && (
        <div className="modal-overlay" role="dialog" aria-modal="true" onClick={() => setAddModalOpen(false)}>
          <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>{t('addMapPoint')}</h3>
              <button type="button" className="btn-icon" onClick={() => setAddModalOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleAddPoint}>
              <div className="modal-body stack-sm">
                <div className="flex-row">
                  <input
                    className="input"
                    placeholder="Rechercher un lieu à géocoder…"
                    value={geoQuery}
                    onChange={(e) => setGeoQuery(e.target.value)}
                  />
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleGeoSearch()}>
                    <Search size={14} />
                  </button>
                </div>
                {geoResults.length > 0 && (
                  <div className="card" style={{ padding: 6 }}>
                    {geoResults.map((g) => (
                      <button
                        key={`${g.lat}-${g.lng}`}
                        type="button"
                        className="autocomplete-item"
                        onClick={() => {
                          setPinDraft((p) => ({ ...p, name: g.name, lat: String(g.lat), lng: String(g.lng) }));
                          setGeoResults([]);
                        }}
                      >
                        <span className="text-sm font-semibold">{g.name}</span>
                        <span className="text-xs text-muted">{g.displayName}</span>
                      </button>
                    ))}
                  </div>
                )}

                <div className="form-grid form-grid-2">
                  <input className="input" placeholder="Nom *" value={pinDraft.name} onChange={(e) => setPinDraft({ ...pinDraft, name: e.target.value })} required />
                  <select className="select" value={pinDraft.type} onChange={(e) => setPinDraft({ ...pinDraft, type: e.target.value as MapPointType })}>
                    <option value="stop">{t('legendStop')}</option>
                    <option value="backup">{t('legendBackup')}</option>
                  </select>
                  <input className="input" type="text" inputMode="decimal" placeholder="Latitude (ex. 32.7)" value={pinDraft.lat} onChange={(e) => setPinDraft({ ...pinDraft, lat: e.target.value })} required />
                  <input className="input" type="text" inputMode="decimal" placeholder="Longitude (ex. -17.0)" value={pinDraft.lng} onChange={(e) => setPinDraft({ ...pinDraft, lng: e.target.value })} required />
                </div>
                <select className="select" value={pinDraft.dayId} onChange={(e) => setPinDraft({ ...pinDraft, dayId: e.target.value })}>
                  <option value="">— {t('fullTrip')} —</option>
                  {trip.days.map((d) => (
                    <option key={d.id} value={d.id}>{d.shortLabel} · {d.title}</option>
                  ))}
                </select>
                <textarea className="textarea" placeholder="Description" value={pinDraft.description} onChange={(e) => setPinDraft({ ...pinDraft, description: e.target.value })} />
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-ghost" onClick={() => setAddModalOpen(false)}>{t('cancel')}</button>
                <button type="submit" className="btn btn-primary">{t('save')}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
