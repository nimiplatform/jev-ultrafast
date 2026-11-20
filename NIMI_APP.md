# Jev Ultrafast

Give Jev Ultrafast one browser task and watch it choose and perform steps in a dedicated Chrome window. It can click, enter text, select options and scroll while reporting its progress.

## Start a task

Install Google Chrome, open the App from Nimi Home and configure Nimi's text-decision and text-generation capabilities. Enter a clear goal and use **Start** to begin. Watch the dedicated browser and stop the task when you need to take over.

The PC App shows its Nimi connection and remote workspace availability separately from the browser task. If either connection is unavailable, use **Retry connection** and inspect the current task before continuing. The last connection reason remains available under **Last connection issue**.

The App opens its own Chrome profile; it does not control your existing personal browser. Website access, sign-in and available page controls can limit what a task can complete.

## Web preview

Keep Jev Ultrafast and Nimi Home open on your PC. Sign in to the Web console with the same Nimi account, confirm a new source in Home when requested, and allow it to use **Jev Ultrafast PC browser workspace** in Home’s Integrations page. Configure this App’s models in Nimi Home.

The console shares the current dedicated-browser task, including page screenshots, visible field values, decisions and the action trail. **Choose next** asks the model; **Execute choice** performs that reviewed action. **Run automatically** continues the App’s loop, and **Stop** requests a stop and discards late model results. Browser actions already performed cannot be rolled back by Stop.

Disconnecting this console leaves the PC task running. Reconnect to inspect its existing state before choosing another action. Closing the PC App ends its worker and dedicated Chrome; task execution does not automatically resume. Use **Export trace** to keep the action trail before replacing or closing the task. An expired or uncertain command result never means an action did not happen.

## Android test build

An Android test build can provide the same PC workspace using its own Nimi sign-in and Home source confirmation. It needs the PC App to remain open; the phone does not run the automated Chrome or models. **Export trace** uses Android's system Save screen. Returning from another app reconnects and reads the existing task, so inspect its state before choosing another action. The current local test build has been exercised in an Android emulator for login, a real navigation task, reconnect and system Save. It is not a public release; other devices, networks and action types retain their separate test limits.

## Review the outcome

A task marked done reflects the agent's decision. Inspect the actual page and result yourself before relying on completion. Browser actions can change website data; use goals whose consequences you understand. Interrupted work is not automatically replayed.

AI decisions follow the configured Nimi Local or Cloud route. Relevant page text and the task goal may be sent to the selected cloud service. Keep sensitive information out of tasks unless you intend that processing.

For help, report the goal, observed step and error to the App provider, removing private page content.
