# Threadline

Double-click **Start Threadline.cmd** on Windows with Node.js 22.19 or newer installed. If the browser opens before the server is ready, refresh http://127.0.0.1:4173. Keep the terminal open. Stop with Ctrl+C. Run one instance per database.

Create the single local account on first launch. Use a unique password. There is no email verification or recovery. The SQLite file beside the app stores your password hash, settings and posts. It is not encrypted. Protect the folder and back up threadline.sqlite when stopped. Signing out leaves scheduling active.

## Try it locally

Choose **Use demo profile**, create a post, add replies, then schedule it or publish immediately. Demo publishing only updates local history. Use Settings to change timezone, format, default slots and theme. Edit a scheduled post to change its date or move it back to Drafts. Duplicate creates a draft. Calendar dates use the workspace timezone.

Bulk Upload accepts UTF-8 CSV with content,date,time columns, up to 100 posts and 5 MB. Use YYYY-MM-DD and HH:MM in workspace time. Quote text containing commas or line breaks and double embedded quotes. Only valid checked rows are submitted.

## Publish to Threads

In Settings, disconnect the current profile if needed. Paste your Threads user access token into the masked field. Select **Remember my login and Threads key on this browser** and click **Connect live Threads account**. Check the username and Live badge. Use a trusted browser profile. Anyone with access to that browser profile can use your saved session.

The login lasts up to 90 days using an HttpOnly cookie. The browser stores the encrypted token and its non-exportable key in IndexedDB. Open http://127.0.0.1:4173/ in the same browser profile after each server restart. Live posts wait for reconnection and overdue posts can publish as soon as you reconnect. Keep the server running. Settings → Forget saved key removes the browser copy. Sign out removes both saved credentials but leaves the active server connection running. Disconnect to stop that connection. The PowerShell method below is optional.

Obtain a user access token for your own Meta Threads app with threads_basic and threads_content_publish permissions. See [Meta Threads API](https://developers.facebook.com/docs/threads/). In PowerShell from this folder, with the earlier server stopped, run

```powershell
$env:THREADS_TOKEN = [System.Net.NetworkCredential]::new('', (Read-Host 'Threads token' -AsSecureString)).Password
try { node server.js } finally { Remove-Item Env:THREADS_TOKEN }
```

Open the local address above. In Settings disconnect demo and connect live. Confirm the username before scheduling. The launcher inherits environment variables, so use the PowerShell command again after restarting if needed. Renew expired tokens yourself. Threadline does not include hosted OAuth or token renewal. Images must be publicly reachable HTTPS URLs. Previewing a URL contacts its host.

Posts are bound to the profile selected at scheduling. Switching profiles does not convert demo posts into live posts. Jobs due while disconnected fail. The scheduler polls every three seconds and processes one job at a time. Keep the computer awake, online and running the server. Overdue jobs run on restart. Review the Failed tab before retrying. Successful reply IDs are saved, but a lost network response can leave a published part unrecorded. Check Threads for duplicates. Removing history does not delete a live post.

## Tests

Run `node test.js` from this folder. Uses an isolated in-memory database and demo profile. No requests to Meta.
