# Campus360 API Contract (Frozen)

Roles: `student`, `faculty`, `management`, `admin`.
Auth header for protected routes: `Authorization: Bearer <jwt_token>`.

## Health
### `GET /health`
- **Response `200`**:
```json
{ "status": "ok", "db": "ok" }
```

## Auth (R4)
### `POST /api/auth/login`
- **Request**:
```json
{ "email": "string", "password": "string" }
```
- **Response `200`**:
```json
{
  "access_token": "string",
  "token_type": "bearer",
  "user": { "id": "string", "name": "string", "email": "string", "role": "student|faculty|management|admin" }
}
```

### `GET /api/auth/me`
- **Roles**: `student`, `faculty`, `management`, `admin`
- **Response `200`**:
```json
{ "id": "string", "name": "string", "email": "string", "role": "student|faculty|management|admin" }
```

## Campus Services & Documents (R2)
### `GET /api/services`
- **Roles**: `student`, `faculty`, `management`, `admin`
- **Response `200`**:
```json
[{ "id": "string", "name": "string", "category": "string", "office_id": "string" }]
```

### `GET /api/services/{id}`
- **Roles**: `student`, `faculty`, `management`, `admin`
- **Response `200`**:
```json
{
  "id": "string",
  "name": "string",
  "description": "string",
  "office": { "name": "string", "building": "string", "floor": "string", "contact": "string" }
}
```

### `GET /api/documents`
- **Roles**: `student`, `faculty`, `management`, `admin`
- **Response `200`**:
```json
[{ "id": "string", "title": "string", "date": "YYYY-MM-DD", "source_type": "string" }]
```

### `POST /api/documents`
- **Roles**: `management`, `admin`
- **Request**: `multipart/form-data` (`file`, `title`, `date`)
- **Response `201`**:
```json
{ "id": "string", "title": "string", "date": "YYYY-MM-DD", "chunks_indexed": 0 }
```

## Grounded AI Assistant (R2)
### `POST /api/assistant/ask`
- **Roles**: `student`, `faculty`, `management`, `admin`
- **Request**:
```json
{ "question": "string" }
```
- **Response `200`**:
```json
{
  "answer": "string",
  "citations": [{ "title": "string", "date": "YYYY-MM-DD" }],
  "confidence": 0.92,
  "office": { "name": "string", "building": "string", "floor": "string", "contact": "string" },
  "navigate_to": "node_id"
}
```

## Indoor Navigation (R1)
### `GET /api/navigation/buildings`
- **Roles**: `student`, `faculty`, `management`, `admin`
- **Response `200`**:
```json
[{ "id": "string", "name": "string", "code": "string", "floors": ["string"] }]
```

### `GET /api/navigation/qr/{code}`
- **Roles**: `student`, `faculty`, `management`, `admin`
- **Response `200`**:
```json
{ "node_id": "string", "building_id": "string", "floor": "string", "label": "string" }
```

### `POST /api/navigation/route`
- **Roles**: `student`, `faculty`, `management`, `admin`
- **Request**:
```json
{ "source_id": "string", "destination_id": "string", "accessible": false }
```
- **Response `200`**:
```json
{
  "steps": ["string"],
  "distance_m": 42.5,
  "floor_changes": 1,
  "path_node_ids": ["string"]
}
```

## Attendance & Timetable (R3)
### `GET /api/attendance/me`
- **Roles**: `student`, `faculty`
- **Response `200`**:
```json
[{ "course_code": "string", "attended": 18, "total": 20, "percentage": 90.0 }]
```

### `POST /api/attendance/mark`
- **Roles**: `faculty`, `admin`
- **Request**:
```json
{ "course_code": "string", "date": "YYYY-MM-DD", "records": [{ "student_id": "string", "present": true }] }
```
- **Response `200`**:
```json
{ "marked": 1 }
```

### `GET /api/timetable/me`
- **Roles**: `student`, `faculty`
- **Response `200`**:
```json
[{ "day": "Mon", "slot": "09:00-10:00", "course_code": "string", "room_node_id": "string" }]
```

### `POST /api/timetable/change`
- **Roles**: `faculty`, `management`, `admin`
- **Request**:
```json
{ "course_code": "string", "day": "Mon", "slot": "09:00-10:00", "room_node_id": "string", "reason": "string" }
```
- **Response `200`**:
```json
{ "id": "string", "status": "updated" }
```

## Notices, Notifications & Audit (R3, R4)
### `GET /api/notices`
- **Roles**: `student`, `faculty`, `management`, `admin`
- **Response `200`**:
```json
[{ "id": "string", "title": "string", "body": "string", "created_at": "ISO8601", "read": false }]
```

### `POST /api/notices`
- **Roles**: `faculty`, `management`, `admin`
- **Request**:
```json
{ "title": "string", "body": "string", "target_roles": ["student"] }
```
- **Response `201`**:
```json
{ "id": "string", "title": "string", "created_at": "ISO8601" }
```

### `POST /api/notices/{id}/read`
- **Roles**: `student`, `faculty`, `management`, `admin`
- **Response `200`**:
```json
{ "id": "string", "read": true }
```

### `GET /api/notifications`
- **Roles**: `student`, `faculty`, `management`, `admin`
- **Response `200`**:
```json
[{ "id": "string", "type": "string", "message": "string", "read": false, "created_at": "ISO8601" }]
```

### `GET /api/admin/audit-logs`
- **Roles**: `admin`
- **Response `200`**:
```json
[{ "id": "string", "actor_id": "string", "action": "string", "resource": "string", "created_at": "ISO8601" }]
```
