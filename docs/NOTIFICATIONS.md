# Notifications — what is implemented (honest scope)

- **In-app notifications:** backend records + badge/panel. Frontend polls
  `GET /api/notifications/unread-count` every 15s (requirement: class-change
  notification within 1 minute — met while the app is open).
- **Browser notifications:** Web Notifications API. Clicking the bell asks
  permission; when the unread count increases, the newest notification is
  shown as an OS/browser notification and clicking it opens the related page.
  This works **only while the Campus360 tab is open**. It is not push.
- **Not implemented:** Firebase Cloud Messaging (FCM) push to closed
  browsers/phones. To add it: create a Firebase project, add a service
  worker (`firebase-messaging-sw.js`), store device tokens per user in the
  backend, and send via FCM HTTP v1 using a server key kept only in `.env`
  (`FCM_SERVER_KEY`). No such key is committed in this repo.
- Emergency notices, timetable changes, low-attendance, assignments and
  tests all create in-app notifications through the same pipeline.
