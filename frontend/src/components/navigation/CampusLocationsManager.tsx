import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  MapPin,
  Plus,
  Save,
  Search,
  Trash2,
  X,
} from "lucide-react";

import { api, ApiError } from "../../services/api";
import type {
  CampusLocation,
  GeocodeResponse,
  LocationType,
} from "../../types/navigation";
import { formatLocationTypeLabel } from "../../utils/googleMapsLoader";
import { Badge, Button, Input, Spinner, useToast } from "../ui";

const LOCATION_TYPES: LocationType[] = [
  "gate",
  "academic_block",
  "admin_block",
  "library",
  "laboratory",
  "classroom",
  "office",
  "canteen",
  "auditorium",
  "parking",
  "hostel",
  "sports",
  "facility",
  "entrance",
  "building",
];

interface CampusLocationsManagerProps {
  open: boolean;
  locations: CampusLocation[];
  indoorNodeIds: string[];
  onClose: () => void;
  onChanged: () => Promise<void>;
}

export function CampusLocationsManager({
  open,
  locations,
  indoorNodeIds,
  onClose,
  onChanged,
}: CampusLocationsManagerProps) {
  const { t } = useTranslation();
  const { showToast } = useToast();

  const [editingId, setEditingId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [id, setId] = useState("");
  const [name, setName] = useState("");
  const [locationType, setLocationType] = useState<LocationType>("facility");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [buildingName, setBuildingName] = useState("");
  const [floorNumber, setFloorNumber] = useState("");
  const [roomNumber, setRoomNumber] = useState("");
  const [description, setDescription] = useState("");
  const [entranceInfo, setEntranceInfo] = useState("");
  const [entranceNodeId, setEntranceNodeId] = useState("");
  const [indoorNodeId, setIndoorNodeId] = useState("");
  const [isPublic, setIsPublic] = useState(true);
  const [isEntrance, setIsEntrance] = useState(false);

  const [geocodeQuery, setGeocodeQuery] = useState("");
  const [geocoding, setGeocoding] = useState(false);
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const startCreate = () => {
    setCreating(true);
    setEditingId(null);
    setId("");
    setName("");
    setLocationType("facility");
    setLatitude("");
    setLongitude("");
    setBuildingName("");
    setFloorNumber("");
    setRoomNumber("");
    setDescription("");
    setEntranceInfo("");
    setEntranceNodeId("");
    setIndoorNodeId("");
    setIsPublic(true);
    setIsEntrance(false);
  };

  const startEdit = (loc: CampusLocation) => {
    setCreating(false);
    setEditingId(loc.id);
    setId(loc.id);
    setName(loc.name);
    setLocationType((loc.location_type as LocationType) || "facility");
    setLatitude(loc.latitude !== null ? String(loc.latitude) : "");
    setLongitude(loc.longitude !== null ? String(loc.longitude) : "");
    setBuildingName(loc.building_name ?? "");
    setFloorNumber(loc.floor_number ?? "");
    setRoomNumber(loc.room_number ?? "");
    setDescription(loc.description ?? "");
    setEntranceInfo(loc.entrance_info ?? "");
    setEntranceNodeId(loc.entrance_node_id ?? "");
    setIndoorNodeId(loc.indoor_node_id ?? "");
    setIsPublic(loc.is_public);
    setIsEntrance(loc.is_entrance);
  };

  const handleGeocode = async () => {
    const q = geocodeQuery.trim();
    if (!q) return;
    setGeocoding(true);
    try {
      const res = await api.get<GeocodeResponse>(
        `/api/navigation/geocode?address=${encodeURIComponent(q)}`
      );
      if (res.results.length === 0) {
        showToast("No geocoding match found for that address.", "info");
        return;
      }
      const first = res.results[0];
      setLatitude(String(first.latitude));
      setLongitude(String(first.longitude));
      showToast(
        `Coordinates filled from geocoding: ${first.formatted_address ?? q}`,
        "success"
      );
    } catch (err) {
      showToast(
        err instanceof ApiError
          ? err.detail
          : "Geocoding requires GOOGLE_MAPS_SERVER_API_KEY on the backend.",
        "error"
      );
    } finally {
      setGeocoding(false);
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    const latTrim = latitude.trim();
    const lngTrim = longitude.trim();
    if ((latTrim === "") !== (lngTrim === "")) {
      showToast("Enter both latitude and longitude, or leave both empty.", "error");
      return;
    }
    const latVal = latTrim === "" ? null : Number(latTrim);
    const lngVal = lngTrim === "" ? null : Number(lngTrim);
    if (latVal !== null && (!Number.isFinite(latVal) || latVal < -90 || latVal > 90)) {
      showToast("Latitude must be between -90 and 90.", "error");
      return;
    }
    if (lngVal !== null && (!Number.isFinite(lngVal) || lngVal < -180 || lngVal > 180)) {
      showToast("Longitude must be between -180 and 180.", "error");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        location_type: locationType,
        latitude: latVal,
        longitude: lngVal,
        building_name: buildingName.trim() || null,
        floor_number: floorNumber.trim() || null,
        room_number: roomNumber.trim() || null,
        description: description.trim(),
        entrance_info: entranceInfo.trim() || null,
        entrance_node_id: entranceNodeId.trim() || null,
        indoor_node_id: indoorNodeId.trim() || null,
        is_public: isPublic,
        is_entrance: isEntrance,
      };
      if (creating) {
        await api.post("/api/navigation/locations", {
          id: id.trim().toLowerCase(),
          ...payload,
        });
        showToast("Campus location created.", "success");
      } else if (editingId) {
        await api.put(`/api/navigation/locations/${editingId}`, payload);
        showToast("Campus location updated.", "success");
      }
      await onChanged();
      setCreating(false);
      setEditingId(null);
    } catch (err) {
      showToast(err instanceof ApiError ? err.detail : "Could not save location.", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (locId: string) => {
    try {
      await api.delete(`/api/navigation/locations/${locId}`);
      showToast("Location deleted.", "success");
      if (editingId === locId) setEditingId(null);
      await onChanged();
    } catch (err) {
      showToast(err instanceof ApiError ? err.detail : "Could not delete location.", "error");
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("navigation.manageLocationsTitle")}
      className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-[#E2E8F0] bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#E2E8F0] bg-[#0B1F3A] px-6 py-4 text-white">
          <div>
            <h2 className="text-base font-bold">{t("navigation.manageLocationsTitle")}</h2>
            <p className="text-xs text-[#CBD5E1]">
              {t("navigation.manageLocationsSubtitle")}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="gold" className="px-3 py-1.5 text-xs" onClick={startCreate}>
              <Plus className="h-3.5 w-3.5" />
              <span>Add Location</span>
            </Button>
            <button
              type="button"
              onClick={onClose}
              aria-label={t("common.close")}
              className="rounded-xl p-1.5 text-[#CBD5E1] hover:bg-white/10 hover:text-white cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="grid flex-1 grid-cols-1 overflow-hidden md:grid-cols-[300px_minmax(0,1fr)]">
          {/* Locations list */}
          <div className="overflow-y-auto border-b border-[#E2E8F0] bg-[#F8FAFC] p-3 md:border-b-0 md:border-r">
            <div className="space-y-1.5">
              {locations.map((loc) => (
                <button
                  key={loc.id}
                  type="button"
                  onClick={() => startEdit(loc)}
                  className={`flex w-full items-start gap-2.5 rounded-xl border p-2.5 text-left transition-colors cursor-pointer ${
                    editingId === loc.id
                      ? "border-[#1D4ED8] bg-[#EFF6FF]"
                      : "border-[#E2E8F0] bg-white hover:bg-[#EFF6FF]/60"
                  }`}
                >
                  <MapPin
                    className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                      loc.has_coordinates ? "text-[#059669]" : "text-[#EA580C]"
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-[#0B1F3A]">
                      {loc.name}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                      <Badge tone={loc.has_coordinates ? "success" : "orange"}>
                        {loc.has_coordinates ? "GPS set" : "Needs GPS"}
                      </Badge>
                      <span className="text-[10px] text-[#64748B]">
                        {formatLocationTypeLabel(loc.location_type)}
                      </span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Editor form */}
          <div className="overflow-y-auto p-5">
            {!creating && !editingId ? (
              <div className="flex h-full min-h-[240px] flex-col items-center justify-center text-center">
                <MapPin className="h-8 w-8 text-[#94A3B8]" />
                <p className="mt-2 text-sm font-semibold text-[#0B1F3A]">
                  Select a campus location to configure real GPS coordinates
                </p>
                <p className="mt-1 max-w-sm text-xs text-[#64748B]">
                  No building coordinates are fabricated. Add verified latitude/longitude for Main Gate, Admin Block, Academic Block, and other facilities.
                </p>
              </div>
            ) : (
              <form onSubmit={handleSave} className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Input
                    label="Location ID (slug)"
                    value={id}
                    disabled={!creating}
                    required
                    placeholder="e.g. main-gate"
                    onChange={(e) => setId(e.target.value)}
                  />
                  <Input
                    label="Location Name"
                    value={name}
                    required
                    onChange={(e) => setName(e.target.value)}
                  />
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-semibold uppercase tracking-[0.04em] text-[#334155]">
                      Type
                    </label>
                    <select
                      value={locationType}
                      onChange={(e) => setLocationType(e.target.value as LocationType)}
                      className="rounded-xl border border-[#CBD5E1] bg-white px-3 py-2.5 text-sm text-[#0B1F3A]"
                    >
                      {LOCATION_TYPES.map((lt) => (
                        <option key={lt} value={lt}>
                          {formatLocationTypeLabel(lt)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <Input
                    label="Building Name"
                    value={buildingName}
                    onChange={(e) => setBuildingName(e.target.value)}
                  />
                  <Input
                    label="Floor"
                    value={floorNumber}
                    placeholder="G1, F1, F2, F3"
                    onChange={(e) => setFloorNumber(e.target.value)}
                  />
                  <Input
                    label="Room Number"
                    value={roomNumber}
                    onChange={(e) => setRoomNumber(e.target.value)}
                  />
                </div>

                {/* Geocode helper (calls backend Google Geocoding API) */}
                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                  <label className="block text-[11px] font-bold uppercase tracking-[0.05em] text-[#334155]">
                    Lookup Coordinates via Geocoding API
                  </label>
                  <div className="mt-2 flex gap-2">
                    <input
                      type="text"
                      value={geocodeQuery}
                      onChange={(e) => setGeocodeQuery(e.target.value)}
                      placeholder="Enter real college address or landmark..."
                      className="min-w-0 flex-1 rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-xs text-[#0B1F3A]"
                    />
                    <Button
                      variant="ghost"
                      className="px-3 py-1.5 text-xs"
                      disabled={geocoding || !geocodeQuery.trim()}
                      onClick={() => void handleGeocode()}
                    >
                      {geocoding ? <Spinner size="sm" /> : <Search className="h-3.5 w-3.5" />}
                      <span>Lookup</span>
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Input
                    label="Latitude (-90 to 90)"
                    type="number"
                    step="any"
                    value={latitude}
                    placeholder="Leave blank if unknown"
                    onChange={(e) => setLatitude(e.target.value)}
                  />
                  <Input
                    label="Longitude (-180 to 180)"
                    type="number"
                    step="any"
                    value={longitude}
                    placeholder="Leave blank if unknown"
                    onChange={(e) => setLongitude(e.target.value)}
                  />
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-semibold uppercase tracking-[0.04em] text-[#334155]">
                      Building Entrance Node
                    </label>
                    <select
                      value={entranceNodeId}
                      onChange={(e) => setEntranceNodeId(e.target.value)}
                      className="rounded-xl border border-[#CBD5E1] bg-white px-3 py-2.5 text-xs text-[#0B1F3A]"
                    >
                      <option value="">None</option>
                      {indoorNodeIds.map((nid) => (
                        <option key={nid} value={nid}>
                          {nid}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-semibold uppercase tracking-[0.04em] text-[#334155]">
                      Indoor Graph Node
                    </label>
                    <select
                      value={indoorNodeId}
                      onChange={(e) => setIndoorNodeId(e.target.value)}
                      className="rounded-xl border border-[#CBD5E1] bg-white px-3 py-2.5 text-xs text-[#0B1F3A]"
                    >
                      <option value="">None (outdoor only)</option>
                      {indoorNodeIds.map((nid) => (
                        <option key={nid} value={nid}>
                          {nid}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <Input
                  label="Description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
                <Input
                  label="Entrance Instructions"
                  value={entranceInfo}
                  onChange={(e) => setEntranceInfo(e.target.value)}
                />

                <div className="flex flex-wrap gap-5 text-xs font-medium text-[#0B1F3A]">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isPublic}
                      onChange={(e) => setIsPublic(e.target.checked)}
                      className="h-4 w-4 accent-[#1D4ED8]"
                    />
                    <span>Visible to visitors (public)</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isEntrance}
                      onChange={(e) => setIsEntrance(e.target.checked)}
                      className="h-4 w-4 accent-[#1D4ED8]"
                    />
                    <span>Campus / building entrance</span>
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-4">
                  {!creating && editingId ? (
                    <Button
                      variant="danger"
                      className="px-3 py-2 text-xs"
                      onClick={() => void handleDelete(editingId)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Delete</span>
                    </Button>
                  ) : (
                    <div />
                  )}
                  <div className="flex gap-2">
                    <Button
                      variant="ghost"
                      onClick={() => {
                        setCreating(false);
                        setEditingId(null);
                      }}
                    >
                      Cancel
                    </Button>
                    <Button type="submit" disabled={saving}>
                      {saving ? <Spinner size="sm" /> : <Save className="h-4 w-4" />}
                      <span>Save Location</span>
                    </Button>
                  </div>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
