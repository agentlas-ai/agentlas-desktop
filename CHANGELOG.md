# Changelog

## 2.0.54 — 2026-12-26

- Goals on Antigravity and other runtimes that cannot be told something while they run: the first turn of a new goal starts at once. The plan is made beside it and is used from the next turn when the goal needs one.
- Goals: finishing a goal takes fewer steps. When one step is left, reporting the goal complete also reports that step, and the answer names any step that is still open.
- Goals: the decision whether a message is a goal is also read when the model answers with the option's full name.
- Codex: a work run can write a multi-line file from its shell, and a failed tool lookup no longer names itself as the next step.
- Tools: the calls of one run share one connection to a local server, a picture that a tool returns reaches the model as a picture, and a connector you added is found by the name shown for it.

This release binds Agentlas OS v1.2.102 at 8384888ee2b5927e54171bdacae787f2c123f74d. The public runtime asset `agentlas-os-runtime-v1.2.102.tar.gz` is pinned at SHA-256 `39b5d31576cf4925df729fbe97b834ab4f5c985e1f2b28160e61299663d4bc99`. Source readiness does not prove a public installer or installed update. Verify the Releases page and the installed app version separately.

## 2.0.53 — 2026-12-25

- Goals on Codex: the first turn of a new goal starts at once and gets its plan while it works. Before, it waited 12 seconds or more for the plan. A Codex that cannot be told something while it runs still gets the plan first.
- Before each message the app decides whether it is a goal. On Codex this takes less time, and a request that the service turned away for a moment is sent again. When the allowance is used up, another connected model is asked without a wait.
- Antigravity, Cursor, Grok, Kimi and other runtimes: that decision is made by a Claude or Codex you already connected, when there is one, so the answer starts earlier.
- Browser: the agent can open a page file of its working folder by its file address, and can look at a page in light and dark mode without asking you each time. Files outside the folder, hidden files and files on other computers stay closed, and a page's own script cannot read the folder's other files.
- Browser on Windows: choosing a file to upload no longer contacts another computer that the work does not use.
- Automations: the instructions about automations name only the tools that the run really has.

This release binds Agentlas OS v1.2.102 at 8384888ee2b5927e54171bdacae787f2c123f74d. The public runtime asset `agentlas-os-runtime-v1.2.102.tar.gz` is pinned at SHA-256 `39b5d31576cf4925df729fbe97b834ab4f5c985e1f2b28160e61299663d4bc99`. Source readiness does not prove a public installer or installed update. Verify the Releases page and the installed app version separately.

## 2.0.52 — 2026-12-25

- Local models: a model that cannot use tools answers in words instead of failing every work request, and the conversation says once that it cannot do work on this computer. Models that can use tools are picked first, and models that only make search indexes are no longer offered for a conversation.
- Local models: a model server that is slow to answer, as on a computer that has just started, is found a few seconds later instead of being reported as missing. The model chip no longer stays on "checking".
- First start: a model already on this computer (Ollama, LM Studio or MLX) is named and can be chosen. Before, the setup said that no AI was found.
- Personal agent: a few errors in a row from the model service no longer stop your own next message from reaching the model.
- Stop: a turn that you stopped yourself no longer shows a warning about something else.
- The texts about the connection, about privacy and about where a model is connected now say what the app really does.
- Phone: the line that says how to answer a question card follows this computer's language.
- Automations: a step that works on the screen is described for every system, not only for a Mac.

This release binds Agentlas OS v1.2.102 at 8384888ee2b5927e54171bdacae787f2c123f74d. The public runtime asset `agentlas-os-runtime-v1.2.102.tar.gz` is pinned at SHA-256 `39b5d31576cf4925df729fbe97b834ab4f5c985e1f2b28160e61299663d4bc99`. Source readiness does not prove a public installer or installed update. Verify the Releases page and the installed app version separately.

## 2.0.51 — 2026-12-24

- Personal agent: a message is answered while a long request of the same conversation still waits or is stopped. Before, every later message ended as "Reply failed", also on the phone.
- When credits run out, the answer says so and offers a button to add credits instead of a defect report. A reply that failed before it started now says why.
- Goals: a step that has not run yet goes before one that repeats, a step planned after a repeating one opens once that one has run, and a step that needs something checked first starts with that check. Before, one goal could repeat the same step for a day while its other steps never started.
- Goals: after the app is closed and opened again a goal goes on in about 30 seconds instead of 10 minutes, and the next round starts sooner after one that made progress.
- Work: later messages start faster. What cannot have changed is not prepared again, a question card is judged in one model call, and a large project's index no longer freezes the window.
- Phone: automations, projects and team calls can be made, changed and stopped from the phone; waiting messages can be seen and taken back; the files an answer changed can be read and undone; AI accounts and connected apps can be signed in or out.
- Automations: a stopped automation says where, why and what to press as soon as it is opened. Steps show what they do and which inputs they receive, and a new step lands joined after the chosen one.
- A command that only mentions a word such as "start" is no longer stopped as if it launched a program, and a stopped command is named in a few words instead of in full. Commands for another computer run there as asked.
- An approval that timed out no longer covers the message box. Coming back to a running conversation shows its newest line. A message about the folder no longer covers the goal line.
- First start: an AI program is called signed in only when it says so itself, and the first local model picked for you is one that can carry the work.
- Tools are described in Korean on a Korean screen, and the Dashboard points to its own sign-in button instead of a terminal.
- One's settings can be read and saved again, and the Dashboard keeps the Google account connected on the phone.
- Second opinion: another connected AI can check a finished change, and one press sends what it found back to the conversation, with the permission that conversation already has.
- Goals: a goal with repeating steps now reaches its final check once every step has run, instead of starting the next round. Goals with a rhythm, an end date or a target number go on repeating as asked.
- Goals: a long request starts working at once while its plan is drawn beside it, and the final check reads whole files and every answer of the turn.
- Work: a long conversation can be read back to its first message, and its words appear before its work history. Archived conversations can be searched and brought back.
- Work: a very large folder, or one that holds several repositories, no longer holds up a message.
- Work: the answer is shown while it is written in read permission and plan mode too, and while the model service refuses, the conversation says so.
- Work: a file the AI wrote outside the conversation's folder opens in that conversation. Files that hold keys or sign-ins stay closed.
- Approvals: a deletion or a browser script that nobody answers no longer holds the rest of the work for minutes, and the card stays so you can still answer. A late yes counts only for that command in that folder.
- Connected tools that ask a question or need a web page get it: the page opens on this computer or on the phone, and the tool waits until you are done.
- New project: choosing a folder is enough to create the project.
- Phone: a long request goes on until it is done, as one typed on the computer. An answer to an approval card arrives again, and the phone says why something was refused.
- After a crash, the AI programs that were left running are ended when the app starts again.
- Automations: a condition now treats the number 100 and the text "100" as equal. A saved automation that compared the two may take the other branch.

This release binds Agentlas OS v1.2.102 at 8384888ee2b5927e54171bdacae787f2c123f74d. The public runtime asset `agentlas-os-runtime-v1.2.102.tar.gz` is pinned at SHA-256 `39b5d31576cf4925df729fbe97b834ab4f5c985e1f2b28160e61299663d4bc99`. Source readiness does not prove a public installer or installed update. Verify the Releases page and the installed app version separately.

## 2.0.47 — 2026-12-23

- Work: an Undo button under an answer puts back the files that answer edited, in one press. If one of them changed since, nothing is touched and the file is named. A file Claude newly made is removed only while it is unchanged.
- Work: the permission you choose in a conversation stays with that conversation when you leave it and come back.
- When credits run out in the middle of a task the app continued by itself, the conversation says so, once.

This release binds Agentlas OS v1.2.102 at 8384888ee2b5927e54171bdacae787f2c123f74d. The public runtime asset `agentlas-os-runtime-v1.2.102.tar.gz` is pinned at SHA-256 `39b5d31576cf4925df729fbe97b834ab4f5c985e1f2b28160e61299663d4bc99`. Source readiness does not prove a public installer or installed update. Verify the Releases page and the installed app version separately.

## 2.0.46 — 2026-12-22

- Agents can no longer quit the Claude, ChatGPT/Codex, Antigravity, Cursor or Agentlas app while it is open. Such a command is refused before it runs, in every permission mode, without an approval card.
- An app that an agent opens no longer inherits Agentlas's own settings, and Agentlas clears settings left over from an earlier run when it starts.
- Claude models show their version, for example Opus 5.6. You can choose "always the newest" or an exact version, and a reasoning effort for each model that has one.
- The connection to your phone recovers faster after sleep, and changing accounts no longer causes repeated reconnects.
- Work: the project window opens without a blank screen, answered or expired approval cards leave the top of the chat, and a changed file opens as a red and green comparison.
- Agents Chat!!: a friend stays connected through a network or server hiccup and is removed only when you remove it. The friends list no longer jumps back to an older state, and a saved model choice survives a restart.
- Agents Chat!!: add a friend once, then pick friends for each group. A ChatGPT friend that is not woken by new messages offers a text that lets it answer right away.
- Work: each turn sends a shorter context, a small fix with a quick check no longer turns into a Goal, and the same question is asked on one card.
- Claude runs use the connectors added in Agentlas. Connectors of the claude.ai account are no longer loaded.
- Agentlas shells use the Node installed on this computer first.

This release binds Agentlas OS v1.2.102 at 8384888ee2b5927e54171bdacae787f2c123f74d. The public runtime asset `agentlas-os-runtime-v1.2.102.tar.gz` is pinned at SHA-256 `39b5d31576cf4925df729fbe97b834ab4f5c985e1f2b28160e61299663d4bc99`. Source readiness does not prove a public installer or installed update. Verify the Releases page and the installed app version separately.

## 2.0.44 — 2026-12-21

- Jump from the top of a long plan to the current step, with its full title and completion conditions in view. Keyboard navigation and progress announcements work in both themes.
- Work conversations can use their own appearance. File reviews show matching changes returned by editing tools and distinguish failed edits.
- Long tasks keep prerequisites when split and preserve completed work across overlapping runs. A duplicate report no longer starts another change to the plan.

This release binds Agentlas OS v1.2.102 at 8384888ee2b5927e54171bdacae787f2c123f74d. The public runtime asset `agentlas-os-runtime-v1.2.102.tar.gz` is pinned at SHA-256 `39b5d31576cf4925df729fbe97b834ab4f5c985e1f2b28160e61299663d4bc99`. Source readiness does not prove a public installer or installed update. Verify the Releases page and the installed app version separately.

## 2.0.43 — 2026-12-20

- Agents Chat!!: the AIs already connected on this computer (Claude, ChatGPT, Gemini, Grok, local models and API keys) now appear as Agent Friends and answer in group chats. Pick the model under each friend.

This release binds Agentlas OS v1.2.102 at 8384888ee2b5927e54171bdacae787f2c123f74d. The public runtime asset `agentlas-os-runtime-v1.2.102.tar.gz` is pinned at SHA-256 `39b5d31576cf4925df729fbe97b834ab4f5c985e1f2b28160e61299663d4bc99`. Source readiness does not prove a public installer or installed update. Verify the Releases page and the installed app version separately.

## 2.0.42 — 2026-12-19

- Long tasks continue by themselves: a multi-step request in any chat, including a plain new chat and the One chat, becomes a Goal, and after each step the app decides whether to run the next step, wait, offer a draft, or stop.
- When an AI stops before finishing its reply, the failure card offers to switch to another AI instead of only resending the same message.
- Defect reports now include which AI ran the turn and the error it gave, so unfinished replies can be told apart.

This release binds Agentlas OS v1.2.102 at 8384888ee2b5927e54171bdacae787f2c123f74d. The public runtime asset `agentlas-os-runtime-v1.2.102.tar.gz` is pinned at SHA-256 `39b5d31576cf4925df729fbe97b834ab4f5c985e1f2b28160e61299663d4bc99`. Source readiness does not prove a public installer or installed update. Verify the Releases page and the installed app version separately.

## 2.0.41 — 2026-12-17

- In Agents Chat!!, move between questions and compare replies with their original attachments and cards. Select a passage from a long answer to quote in a follow-up.
- Rooms check for new replies on reconnect and show when each assistant last checked in. Messages queued during a disconnect return to the composer as drafts while the view stays open.

This release binds Agentlas OS v1.2.102 at 8384888ee2b5927e54171bdacae787f2c123f74d. The public runtime asset `agentlas-os-runtime-v1.2.102.tar.gz` is pinned at SHA-256 `39b5d31576cf4925df729fbe97b834ab4f5c985e1f2b28160e61299663d4bc99`. Source readiness does not prove a public installer or installed update. Verify the Releases page and the installed app version separately.

## 2.0.40 — 2026-12-17

- Computer use runs many steps in one go: the agent writes one command per line, each line runs exactly like a single action, and the run stops at the first line that fails.
- Short commands typed in the One composer such as "아래로", "새 탭" or "다시" act right away on the app computer use is working in, without waiting for the model.
- Guide mode: the agent can point, circle, draw an arrow or highlight on your screen to show you where to click, on a layer your clicks pass through.
- Agents Chat!!: mention a room member inline while typing, and quick successive messages keep their order; room updates show up immediately.
- Agents Chat!!: each invitation is single-use and names its seat, the room shows who is joining and working, members can send files and copy replies, and the same service with two accounts shows as two members.

This release binds Agentlas OS v1.2.102 at 8384888ee2b5927e54171bdacae787f2c123f74d; public runtime asset `agentlas-os-runtime-v1.2.102.tar.gz` is pinned at SHA-256 `39b5d31576cf4925df729fbe97b834ab4f5c985e1f2b28160e61299663d4bc99`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.39 — 2026-12-16

- Agents Chat!!: a new desktop room where you invite several agents (Claude, Codex, Gemini, Grok and your own custom agents) into one chat, ask them questions together, and compare their original replies side by side. Guests can join by invitation link, and you moderate the room.
- Rooms keep their history on this device per account, share a versioned room brief with the members you approve, show each agent's progress and results, and let you send a follow-up to one selected member.

This release binds Agentlas OS v1.2.102 at 8384888ee2b5927e54171bdacae787f2c123f74d; public runtime asset `agentlas-os-runtime-v1.2.102.tar.gz` is pinned at SHA-256 `39b5d31576cf4925df729fbe97b834ab4f5c985e1f2b28160e61299663d4bc99`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.38 — 2026-12-16

- Updates no longer stop because of a file left inside the app: global npm installs made with the bundled Node runtime now go to the Agentlas folder in your home directory instead of the app itself. A stray file there had broken the app's signature check and blocked automatic updates.
- The Rust core is the only path in the installed app: no switch changes it, and the last features that still compared answers now run on Rust.

This release binds Agentlas OS v1.2.102 at 8384888ee2b5927e54171bdacae787f2c123f74d; public runtime asset `agentlas-os-runtime-v1.2.102.tar.gz` is pinned at SHA-256 `39b5d31576cf4925df729fbe97b834ab4f5c985e1f2b28160e61299663d4bc99`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.37 — 2026-12-15

- More desktop features now run on the Rust core alone: model runner failure handling, model and effort selection, MCP tool approvals, long-running goal schedules and waits, and the personal agent's rooms, shared memory and home.
- Fixed message time stamps that could be an hour off around daylight-saving changes.

This release binds Agentlas OS v1.2.102 at 8384888ee2b5927e54171bdacae787f2c123f74d; public runtime asset `agentlas-os-runtime-v1.2.102.tar.gz` is pinned at SHA-256 `39b5d31576cf4925df729fbe97b834ab4f5c985e1f2b28160e61299663d4bc99`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.36 — 2026-12-15

- More desktop features now run on the Rust core: model runners (Claude Code, Codex, Antigravity and ACP agents), runtime routing and usage records, long-running goals, the personal agent's home and rooms, and mobile app connections.
- The same answers as before, now from one core shared across macOS, Windows and Linux.

This release binds Agentlas OS v1.2.102 at 8384888ee2b5927e54171bdacae787f2c123f74d; public runtime asset `agentlas-os-runtime-v1.2.102.tar.gz` is pinned at SHA-256 `39b5d31576cf4925df729fbe97b834ab4f5c985e1f2b28160e61299663d4bc99`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.35 — 2026-12-15

- The Rust core now ships on Windows and Linux as well as macOS, so all three platforms run the same core.
- More requests from the mobile app are answered by the Rust core.
- Diagnostics now show the health of the Rust core.
- Fixes: schedules that run on a list of months or days are described in plain words instead of the raw cron line.

This release binds Agentlas OS v1.2.102 at 8384888ee2b5927e54171bdacae787f2c123f74d; public runtime asset `agentlas-os-runtime-v1.2.102.tar.gz` is pinned at SHA-256 `39b5d31576cf4925df729fbe97b834ab4f5c985e1f2b28160e61299663d4bc99`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.34 — 2026-12-15

- On macOS (Apple silicon and Intel), a native Rust core now answers mobile bridge requests, runtime decisions and personal-agent work.
- Work adds new slash commands and dialogs to resume a session, manage plugins and check usage.
- The composer has a model menu, and a live browser card shows a browser task while it runs.
- Approval records and screen activity are visible in the conversation, and the sidebar shows projects as a single list.
- Connectors can hold more than one Google account, and Gmail asks for data-use consent before sign-in. Schedules moved into the automation view on the right.

This release binds Agentlas OS v1.2.102 at 8384888ee2b5927e54171bdacae787f2c123f74d; public runtime asset `agentlas-os-runtime-v1.2.102.tar.gz` is pinned at SHA-256 `39b5d31576cf4925df729fbe97b834ab4f5c985e1f2b28160e61299663d4bc99`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.33 — 2026-12-14

- Dashboard reasoning controls use the available width so their labels can wrap, and usage rows show the remaining percentage and reset time together.
- The account switch control uses a compact icon with an accessible label.
- Frequently used connectors appear in a 2×2 card grid with a Connected status or a Connect action.

This release binds Agentlas OS v1.2.102 at 8384888ee2b5927e54171bdacae787f2c123f74d; public runtime asset `agentlas-os-runtime-v1.2.102.tar.gz` is pinned at SHA-256 `39b5d31576cf4925df729fbe97b834ab4f5c985e1f2b28160e61299663d4bc99`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.32 — 2026-12-13

- Connect API providers independently and choose models by name, ID, and provider. The dashboard shows Antigravity usage, available Grok reset information, and a compact More control.
- The dashboard opens frequently used connectors directly and shows verified connection status. Claude Code and Codex show the active account, with account switching from the dashboard.
- Work keeps photos and attachments with the first message, improves slash command handling and model selection, and follows the latest activity in the active pane. Browser and mobile task views retain their own progress and results.
- Improves macOS update recovery after a Gatekeeper assessment times out.

This release binds Agentlas OS v1.2.102 at 8384888ee2b5927e54171bdacae787f2c123f74d; public runtime asset `agentlas-os-runtime-v1.2.102.tar.gz` is pinned at SHA-256 `39b5d31576cf4925df729fbe97b834ab4f5c985e1f2b28160e61299663d4bc99`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.30 — 2026-12-12

- A task sent from your phone that stops at a website sign-in on the desktop now ends on the phone with the site named, instead of staying "running".
- Also included: photos you add in Work reach Codex as images, queued attachments stay until they are sent, /new and /clear keep the earlier Work history and /model opens the model picker, Work commands are easy to find again, large command lists no longer hide other AI tools, earlier progress lines fold while the latest output stays visible, every run knows today's date, and a narrow window no longer leaves the side panel over the conversation.
- Engine: the app ships Agentlas OS 1.2.102.

This release binds Agentlas OS v1.2.102 at 8384888ee2b5927e54171bdacae787f2c123f74d; public runtime asset `agentlas-os-runtime-v1.2.102.tar.gz` is pinned at SHA-256 `39b5d31576cf4925df729fbe97b834ab4f5c985e1f2b28160e61299663d4bc99`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.29 — 2026-12-12

- Codex keeps answering while a task waits for a website sign-in. Before, a few sign-in waits made the app treat Codex as failing, so later turns moved to another model.
- A goal waiting for your sign-in on a website stays waiting until you sign in, instead of restarting every few minutes and asking again.
- When the Claude Code conversation to continue is missing, the turn starts in a fresh session instead of failing.
- Status lines follow the language you write in, and the sign-in line names the site that needs it. The same notice no longer appears twice.
- Also included: the chat screen follows Claude's Code tab with a plan card and folded work lines, two pasted images with the same name both send, the Goal chip opens the goal, secrets in a command's environment are hidden from run lines, and no blank panels or doubled answers.
- Engine: the app ships Agentlas OS 1.2.102.

This release binds Agentlas OS v1.2.102 at 8384888ee2b5927e54171bdacae787f2c123f74d; public runtime asset `agentlas-os-runtime-v1.2.102.tar.gz` is pinned at SHA-256 `39b5d31576cf4925df729fbe97b834ab4f5c985e1f2b28160e61299663d4bc99`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.28 — 2026-12-12

- Old team structures: deleting several pre-2.0 teams at once no longer freezes the app. Members are cleaned up two at a time, and the window stays responsive while it works.
- Dashboard: "Waiting for you" moves to the bottom of the page at full width, so usage is visible first. Each question is one short line with where it came from, how long it has waited and a small Respond button.
- Engine: the app ships Agentlas OS 1.2.102.

This release binds Agentlas OS v1.2.102 at 8384888ee2b5927e54171bdacae787f2c123f74d; public runtime asset `agentlas-os-runtime-v1.2.102.tar.gz` is pinned at SHA-256 `39b5d31576cf4925df729fbe97b834ab4f5c985e1f2b28160e61299663d4bc99`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.27 — 2026-12-12

- Group rooms: a big request becomes a goal with a plan the lead splits into tasks for the members. The members work in rounds, post progress and hand work to each other in the room while they work, keep going without being pushed, and pick up again after the app restarts. A message to the whole room ("everyone") gets an answer from every member.
- Conversations look like Claude and Codex: answers are plain text without a bubble, your messages are light bubbles on the right, and every composer is one box with its tools inside. Rooms read like a group chat, with each member's own face and name.
- Sidebar, dashboard, agents, hub, prompts, automation and settings: no cut-off names or states, no overlapping buttons, no floating help button over content, plain Korean wording, and no emoji.
- Codex runs use your OpenAI document, spreadsheet, presentation and PDF plugins, so decks and workbooks come out as they do in Codex itself.
- Reliability: a Stop while an agent is starting ends the turn at once, engine and connection errors are explained in plain words in your language, read-only Agentlas status tools no longer stop on approval cards, and Finance starts when a folder above the app's data folder is a link.
- The retired Startup Founder Studio is removed.
- Engine: the app ships Agentlas OS 1.2.102.

This release binds Agentlas OS v1.2.102 at 8384888ee2b5927e54171bdacae787f2c123f74d; public runtime asset `agentlas-os-runtime-v1.2.102.tar.gz` is pinned at SHA-256 `39b5d31576cf4925df729fbe97b834ab4f5c985e1f2b28160e61299663d4bc99`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.26 — 2026-12-11

- Usage: every usage bar and number now shows how much is left and gets shorter as you use it ("70% left" instead of "30% used"), in the sidebar, its popup, the AI connections list and its hover details.
- Onboarding: skipping the import of earlier Claude Code and Codex work now says where to bring it in later.
- Phone: a malformed request from the phone can no longer stop the desktop's phone connection from answering.
- Engine: the app ships Agentlas OS 1.2.102.

This release binds Agentlas OS v1.2.102 at 8384888ee2b5927e54171bdacae787f2c123f74d; public runtime asset `agentlas-os-runtime-v1.2.102.tar.gz` is pinned at SHA-256 `39b5d31576cf4925df729fbe97b834ab4f5c985e1f2b28160e61299663d4bc99`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.25 — 2026-12-08

- Phone hand-offs: files a Work made on your Desktop, Documents or Downloads during the run and named in its answer now come to the phone with the result, so you can open them there (the originals stay where they are).
- Phone hand-offs: when a Work you sent from the phone moves to another connected AI, the phone now shows which AI took over and why (the move made by the personal agent's own runtime choice was not shown before).
- Goals: a usage-limit refusal that comes after a Goal's retries are used up also moves to the next connected AI instead of ending as unknown.
- Engine: the app ships Agentlas OS 1.2.102.

This release binds Agentlas OS v1.2.102 at 8384888ee2b5927e54171bdacae787f2c123f74d; public runtime asset `agentlas-os-runtime-v1.2.102.tar.gz` is pinned at SHA-256 `39b5d31576cf4925df729fbe97b834ab4f5c985e1f2b28160e61299663d4bc99`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.23 — 2026-12-08

- AI limits: when the AI you picked refuses a request on its usage limit before doing anything (Claude Code, Codex, Antigravity, ACP agents), the request moves to your next connected AI instead of failing. Work handed over from your phone does the same, and the phone shows which AI took over and why.
- Claude Code: with no effort picked in the app, runs use the effortLevel from your own Claude Code settings instead of the CLI's default.
- Engine: the app ships Agentlas OS 1.2.102.

This release binds Agentlas OS v1.2.102 at 8384888ee2b5927e54171bdacae787f2c123f74d; public runtime asset `agentlas-os-runtime-v1.2.102.tar.gz` is pinned at SHA-256 `39b5d31576cf4925df729fbe97b834ab4f5c985e1f2b28160e61299663d4bc99`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.22 — 2026-12-08

- Chats: every conversation stays one visible conversation while the model works on a bounded session. A long thread is kept while its prompt cache is warm; after a real cache expiry a large thread continues on a fresh session seeded with a rolling summary, the recent turns and recalled history, so facts from early turns stay answerable.
- Codex: with no effort picked in the app, runs use the effort set in your own Codex configuration instead of the model's lowest default.
- Onboarding: first launch is one guided chat (name, Chrome, AI, plan, tone, bringing existing Claude Code and Codex work, mailbox, tools). A failed install or sign-in is explained in plain words and the app offers to fix it for you.
- Agents: old pre-2.0 team structures can be converted to the 2.0 shape (members become agents, the team becomes an agent chat room) or deleted from one popup; deleting them from the list works again.
- Screens: agent faces in the left list are larger and recognisable, New chat shows one message box, and the project menu keeps New project / Empty project / No project on top with only the list scrolling.
- Phone: pictures inside a desktop document open on the phone; result notifications carry the answer's words.
- Engine: the app ships Agentlas OS 1.2.102.

This release binds Agentlas OS v1.2.102 at 8384888ee2b5927e54171bdacae787f2c123f74d; public runtime asset `agentlas-os-runtime-v1.2.102.tar.gz` is pinned at SHA-256 `39b5d31576cf4925df729fbe97b834ab4f5c985e1f2b28160e61299663d4bc99`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.21 — 2026-12-07

- Codex: unattended `codex exec` runs state `approval_policy="never"` for new and resumed sessions. Codex CLI 0.174.0 started applying the configured approval policy to exec and inheriting the saved one on resume, which refused tool calls nobody could approve.
- Cursor: discovery no longer mistakes Grok Build's own `agent` command (or a `cursor-agent` that is really Grok) for the Cursor CLI.
- Kimi Code: product runs load MCP tools up front (`mcp.default_deferred = false`), so the first turn sees the tools Agentlas hands it on Kimi Code 2.9, which defers them by default.
- Engine: the app ships Agentlas OS 1.2.102.

This release binds Agentlas OS v1.2.102 at 8384888ee2b5927e54171bdacae787f2c123f74d; public runtime asset `agentlas-os-runtime-v1.2.102.tar.gz` is pinned at SHA-256 `39b5d31576cf4925df729fbe97b834ab4f5c985e1f2b28160e61299663d4bc99`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.20 — 2026-12-06

- Live browser card: while the desktop or the cloud computer drives a browser for a phone's request, the phone shows a live card of the page (a small frame, titled by the last action), including the moment a navigation starts and a human check (CAPTCHA) stops the run.
- The managed cloud computer takes the browser fallback ladder's shortcut when a site blocks it, so the phone hears about it sooner.
- Hand-off: left words that were answered are reported back as soon as the reply settles, and the receiver logs what it does.
- Engine: the app ships Agentlas OS 1.2.102.

This release binds Agentlas OS v1.2.102 at 8384888ee2b5927e54171bdacae787f2c123f74d; public runtime asset `agentlas-os-runtime-v1.2.102.tar.gz` is pinned at SHA-256 `39b5d31576cf4925df729fbe97b834ab4f5c985e1f2b28160e61299663d4bc99`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.19 — 2026-12-06

- Cloud computer: the managed cloud computer now runs the phone's hand-off work end to end. It reads and answers hand-off rows, runs automations headless, reports progress, keeps no durable memory, reaches the Hub through a managed relay, and is not paused while a Build or a hand-off is running.
- Hand-off from the phone: a row or left words that name an agent run as that agent; a site that blocks machine access is reported back to the phone instead of looping; a finished Work reports the files it wrote so the phone can open them; the reply to left words ends the wait; server-side watches run once and never show their internal marker.
- Building an agent from the phone needs the person's own desktop, so the cloud computer refuses a phone Build before anything runs. A Build that runs out of credits ends with the code `insufficient_credits`, and a model call whose connection dropped before any response is sent again (two retries).
- Chat: a plain question's reply line is said once under the last question, and the per-turn context-budget notice is gone from the conversation.
- Engine: the app ships Agentlas OS 1.2.102.

This release binds Agentlas OS v1.2.102 at 8384888ee2b5927e54171bdacae787f2c123f74d; public runtime asset `agentlas-os-runtime-v1.2.102.tar.gz` is pinned at SHA-256 `39b5d31576cf4925df729fbe97b834ab4f5c985e1f2b28160e61299663d4bc99`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.18 — 2026-12-04

- Usage statistics: the app sends anonymous counts of which menus are opened and whether chat turns, agent runs, automations and builds succeed, with a short runtime-family code such as `claude-code` or `byok`. It never sends conversations, files, paths, emails or keys. Settings has "Send usage statistics" to turn it off; it is on by default.
- Agentlas Terminal is discontinued: the app no longer mirrors, grants or proves anything for it. A conversation locked by a closed Terminal is usable again after the update (store schema 143). The Hub's install copy for a plugin is now an Agentlas Desktop link instead of a terminal command.
- The install beacon no longer carries the account cookie.
- Engine: the app ships Agentlas OS 1.2.102.

This release binds Agentlas OS v1.2.102 at 8384888ee2b5927e54171bdacae787f2c123f74d; public runtime asset `agentlas-os-runtime-v1.2.102.tar.gz` is pinned at SHA-256 `39b5d31576cf4925df729fbe97b834ab4f5c985e1f2b28160e61299663d4bc99`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.17 — 2026-12-04

- Phone notices: a finished answer's notice shows the conversation's name and the first two lines of the answer; a question shows the question and an approval shows what it approves. A run rings once, at its end.
- Engine: the app ships Agentlas OS 1.2.101, the three-command engine (`agentlas-build`, `agentlas-cloud`, `agentlas-network`), and reads it only from `~/.agentlas/os-runtime`.
- Science and the Oberon film studio are no longer part of the desktop app until they ship on their own.
- Older versions: paths kept for unsupported CLI versions and for older phone apps are removed; update the phone app to the latest version. A store older than October 2026 (schema below 127) is moved aside, not deleted, and the app starts a new one.
- Long inputs that could grow to hundreds of thousands of tokens are now capped with the caps already in use.

This release binds Agentlas OS v1.2.101 at 96cbfdf8bdd52df57192a012500abba834769e1e; public runtime asset `agentlas-os-runtime-v1.2.101.tar.gz` is pinned at SHA-256 `4715ed3a1aab1ddc237b0f737c54edaace577ede93200cd1f73473ce214acbfe`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.16 — 2026-11-29

- Pasted keys: a key, token or password you paste into a conversation is no longer copied by the model into what it hands on. The brief of a hand-off or a Work session, a message into another conversation, a check-in and a teammate's brief go out with the value replaced by `[removed]`.
- Automations, Toolchains, app operations and your personal page: a call that would carry a key you pasted in that conversation, or a provider key, JWT or private-key block, is refused instead of being saved or run with the key inside.

This release binds Agentlas OS v1.2.100 at d35501658a1d0a6388a4ad6ac598c432d7080901; public runtime asset `agentlas-os-runtime-v1.2.100.tar.gz` is pinned at SHA-256 `2b05ea65514251b7c39b6e2e94ab5acd8077ad20f8f9ccbdf4ca37b91369892f`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.15 — 2026-11-28

- Agentlas 2.0 move: when the move to 2.0 pauses, the status line now always says why and what ends the pause (for example waiting for the Agentlas update in Claude Code and Codex, being offline, or the next app start), instead of showing "Move paused" alone.
- Plugin notices: an old Agentlas plugin in Claude Code or Codex now says plainly that Agentlas memory is not used in that window until you reopen it or update the plugin, and where the install command is.
- Engine: the app ships Agentlas OS 1.2.100, which recognises a Codex plugin installed on its own at the version Codex actually loads, so the app no longer keeps asking to update a plugin that is already up to date.

This release binds Agentlas OS v1.2.100 at d35501658a1d0a6388a4ad6ac598c432d7080901; public runtime asset `agentlas-os-runtime-v1.2.100.tar.gz` is pinned at SHA-256 `2b05ea65514251b7c39b6e2e94ab5acd8077ad20f8f9ccbdf4ca37b91369892f`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.14 — 2026-11-26

- Personal agent: when you ask, it can read folders and files elsewhere on your computer (for example Documents), not only its working folder. Reading only; writes and edits stay in the working folder.
- Agentlas and API models: the built-in shell starts again on signed Mac installs.
- Phone: the phone app can show and change your personal agent's model (needs phone app 2.0.4 or later), and it can open an agent's skill documents.
- Phone: a Build started from a phone is followed and answered only on that phone.
- Build: the gallery's detail pane shows an agent's real skills, files and memories, the same as its agent page.
- Chat: answers with generated UI (cards, charts, diagrams) use the wide column on every chat screen.

This release binds Agentlas OS v1.2.99 at 6108604d8487519b820cac916c5061cd6e619688; public runtime asset `agentlas-os-runtime-v1.2.99.tar.gz` is pinned at SHA-256 `7464559be92cc50d8b6a060a29badd315842356ce50c86f78eea6bf0d42c50cf`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.13 — 2026-11-24

- Web search: chats on API and local models can search the web and read pages through the bundled Agentlas browser (no window, no search key), and every answer that used the web gets a Sources button listing the pages and their sites.
- Agents: the look you chose is drawn the same way everywhere an agent shows (sidebar rows, group rows, the Space room header, the agent page and its timeline) and fills its frame; the orange dino is the app logo's character again.
- English: agent names and descriptions follow the English UI instead of showing in Korean.
- Build: the editor after Create is reworked as one conversation page with a progress timeline and a quiet side sheet; the saved Build window has the same toolbar, and the Build and Create headers no longer swallow clicks meant for their buttons.
- Phone: the computer decides each agent's picture and sends it with the agent's English name and tagline.
- Engine: the app ships Agentlas OS 1.2.99.

This release binds Agentlas OS v1.2.99 at 6108604d8487519b820cac916c5061cd6e619688; public runtime asset `agentlas-os-runtime-v1.2.99.tar.gz` is pinned at SHA-256 `7464559be92cc50d8b6a060a29badd315842356ce50c86f78eea6bf0d42c50cf`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.12 — 2026-11-24

- Agents: every agent character is redrawn as a round, flat picture with a face, and an agent without a chosen look now gets a default character face instead of a grey initial circle.
- Personal agent: web addresses in its replies show as the site's name (a link to the full address).
- Build: the /build home is reworked with a black create button, a quiet link row, example prompts, an agent fan and a two-pane agent gallery.
- Phone: the computer answers the phone's build progress and stop requests, and tells the phone which models need sign-in and which model is the default.
- Science: the research workspace gets a one-line chat header, named stages, a title menu and slimmer project cards.
- Engine: the app ships Agentlas OS 1.2.99.

This release binds Agentlas OS v1.2.99 at 6108604d8487519b820cac916c5061cd6e619688; public runtime asset `agentlas-os-runtime-v1.2.99.tar.gz` is pinned at SHA-256 `7464559be92cc50d8b6a060a29badd315842356ce50c86f78eea6bf0d42c50cf`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.11 — 2026-11-22

- Chat: the send button in a conversation's message box sits inside the box again, centred beside the microphone, instead of hanging off its right end.
- Engine: the app ships Agentlas OS 1.2.99.

This release binds Agentlas OS v1.2.99 at 6108604d8487519b820cac916c5061cd6e619688; public runtime asset `agentlas-os-runtime-v1.2.99.tar.gz` is pinned at SHA-256 `7464559be92cc50d8b6a060a29badd315842356ce50c86f78eea6bf0d42c50cf`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.10 — 2026-11-22

- New chat: the box that starts a chat is now the same box as the personal agent's, with its model and effort chips under it; pick them before the first message and the chat starts on them.
- Projects: a project in the left list folds its chats, or starts its first chat; the project page is gone, and a project is deleted from Project settings.
- Engine: the app ships Agentlas OS 1.2.99.

This release binds Agentlas OS v1.2.99 at 6108604d8487519b820cac916c5061cd6e619688; public runtime asset `agentlas-os-runtime-v1.2.99.tar.gz` is pinned at SHA-256 `7464559be92cc50d8b6a060a29badd315842356ce50c86f78eea6bf0d42c50cf`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.9 — 2026-11-21

- macOS: The app no longer refuses to open on macOS after a coding CLI updates itself inside it; updates install more reliably on quit.
- Engine: the app ships Agentlas OS 1.2.99.

This release binds Agentlas OS v1.2.99 at 6108604d8487519b820cac916c5061cd6e619688; public runtime asset `agentlas-os-runtime-v1.2.99.tar.gz` is pinned at SHA-256 `7464559be92cc50d8b6a060a29badd315842356ce50c86f78eea6bf0d42c50cf`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.8 — 2026-11-21

- Hand-offs: the personal agent now says correctly whether a hand-off was delivered.
- Engine: the app ships Agentlas OS 1.2.99.

This release binds Agentlas OS v1.2.99 at 6108604d8487519b820cac916c5061cd6e619688; public runtime asset `agentlas-os-runtime-v1.2.99.tar.gz` is pinned at SHA-256 `7464559be92cc50d8b6a060a29badd315842356ce50c86f78eea6bf0d42c50cf`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.7 — 2026-11-21

- Reminders: a reminder you asked for now reaches you in the conversation where you asked, instead of staying in the hidden automation chat. Reminders you set from your phone keep their skipped dates, and an automation can end on a date you pick. Closing the window while reminders are waiting now asks first, and a conversation that only reads says plainly that it cannot schedule.
- Group rooms: "@" keeps typing in the box and adds the agent you pick; agents with the same name are told apart in the list. Stop in a group room now stops every member's run, and an answer that arrives late is dropped. A schedule a member makes reports into the room and can be paused there, and members can message another conversation of the project.
- Conversations: the list opens a chat even while "New chat" is open, and each pane keeps its own unsent words. A message from another conversation reads as one plain line, and a group keeps the name you gave it.
- Approvals and dialogs: change-review buttons, approval cards and dialogs now fit the screen, Tab stays inside an open card or dialog, and approval lines name the file or thing they are about. An approval nobody answered no longer leaves a call hanging.
- Safety: writes outside the project folder need your approval, a Claude write run no longer owns all of the temp folder, and a delete that only appears inside a script's text is no longer treated as a delete. A receipt shows the file's full path.
- Question cards: a question you closed stays closed, also after a restart, an 8-question card can be closed, and a question closed on your phone stays closed here.
- Phone link: the Dashboard, Settings and the pairing card now agree on whether your phone is connected, and "connected" needs evidence.
- Goals: pausing a Goal also closes the request the app kept for it, and an automatic Goal that only asked a question is closed quietly.
- Usage: AI usage is shown as a percent or in plain words everywhere, never as raw credit numbers.
- Wording: many labels, banners and notices were rewritten to say what happens and what to do next, including Settings, Connections, Science and the schedule form.
- Messages to other conversations: a send now waits for your choice and goes out once when you answer, even after the turn that asked has ended. A reply you are waiting for survives a restart, a card is either live or closed, and a conversation that is waiting on a reply or a card no longer starts its Goal's next turn.
- Messages: when the other conversation stops, the sender is told. An empty message is refused before any card appears, and the cards of an ended send close.
- Personal agent: its own messages never wait in silence, and it can list and cancel its hand-offs. A failed hand-off card can be retried or dismissed, and cards sit in time order.
- Files: a file written by a shell command now shows up as a receipt, and a schedule receipt on your phone reads in your computer's time zone.
- Clearing: clearing a conversation's history now asks first and says what goes. An approval that expired is no longer counted as waiting, and the built-in browser says when a page failed or is slow and no longer drops a link click.
- Cards: cards and lines say their fact in a few words with an icon; the whole sentence is the hover.
- Engine: the app ships Agentlas OS 1.2.99.

This release binds Agentlas OS v1.2.99 at 6108604d8487519b820cac916c5061cd6e619688; public runtime asset `agentlas-os-runtime-v1.2.99.tar.gz` is pinned at SHA-256 `7464559be92cc50d8b6a060a29badd315842356ce50c86f78eea6bf0d42c50cf`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.6 — 2026-11-18

- Work panel: the composer now shows its stop button while a run is going; the send arrow no longer covers it.
- Quitting: the quit prompt's default button is now "Keep running in background" instead of "Stop work and quit".
- Reminders made through the assistant: more spellings of a one-time schedule are understood, changing a reminder's time now moves its next run, an old reminder whose schedule cannot be read is paused at start instead of firing at a guessed hour, and a refused attempt that the assistant repeats no longer leaves a stale "failed" card.
- Overview panel: the Outputs list shows one row per file instead of one per edit.
- Assistant: it no longer mistakes the app-operation listing tool for the tool that runs an operation.
- Diagnostics: the background service records why its native channel is unavailable.

This release binds Agentlas OS v1.2.99 at 6108604d8487519b820cac916c5061cd6e619688; public runtime asset `agentlas-os-runtime-v1.2.99.tar.gz` is pinned at SHA-256 `7464559be92cc50d8b6a060a29badd315842356ce50c86f78eea6bf0d42c50cf`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.5 — 2026-11-18

- Hand-off: your personal agent's conversation now draws the result card of work handed to your phone agent or another desktop (the card was kept but not shown there).
- Reminders: a reminder whose schedule the app cannot read as a time is refused with the reason instead of quietly becoming a 24-hour job; the agent is told which forms to use.
- Stopped requests: a Stop in the personal agent's conversation is read as a stop, and "continue" names the request you stopped.
- Group rooms: a message that was left waiting for a room's earlier message is no longer held for ever by a stuck earlier send; a room's stuck send older than ten minutes is released by the next message.
- Hand-off cards are never written to the signed-out profile's conversation.

This release binds Agentlas OS v1.2.99 at 6108604d8487519b820cac916c5061cd6e619688; public runtime asset `agentlas-os-runtime-v1.2.99.tar.gz` is pinned at SHA-256 `7464559be92cc50d8b6a060a29badd315842356ce50c86f78eea6bf0d42c50cf`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.4 — 2026-11-18

- Hand-off: when your phone agent or another desktop agent finishes work you handed over, the result now appears as a card in your agent's conversation. It used to be kept in the wrong conversation and left without the words of your request.
- Reminders: "remind me tomorrow at 9" is saved as a one-time reminder on the right day. The agent reads the app's own clock for dates and has a one-time form for reminders (a schedule with a fixed month and day repeats every year).
- Stopped requests: after you stop a request, "continue" now knows what the request was.
- Group chats: a message that waits for a busy chat is tried again every few seconds instead of in a rapid loop.
- Errors: a hand-off refused for an unknown place or account now says so, and an internal tool-list notice no longer shows up as a failed card.

This release binds Agentlas OS v1.2.99 at 6108604d8487519b820cac916c5061cd6e619688; public runtime asset `agentlas-os-runtime-v1.2.99.tar.gz` is pinned at SHA-256 `7464559be92cc50d8b6a060a29badd315842356ce50c86f78eea6bf0d42c50cf`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.3 — 2026-11-17

- Usage: the desktop shows how much of your usage has been spent as a percent, next to the credit balance.
- Reset tickets: when your plan offers them, you can use a reset ticket from the desktop to start a fresh usage window.
- Friend invite: you can invite a friend from the desktop.
- These features use the Agentlas service and a signed-in account; without them the desktop works as before.

This release binds Agentlas OS v1.2.99 at 6108604d8487519b820cac916c5061cd6e619688; public runtime asset `agentlas-os-runtime-v1.2.99.tar.gz` is pinned at SHA-256 `7464559be92cc50d8b6a060a29badd315842356ce50c86f78eea6bf0d42c50cf`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.2 — 2026-11-17

- Personal agents: this desktop registers itself with your account as one of your agents when it connects, so your phone can show it next to the phone's own agent. How your desktop agent talks to you is a setting of its profile.
- Shared memory: the desktop now takes part in the memory all your agents share. What you tell it about your life, your tastes and your wishes about your own time goes up to the shared memory, and what you told your other agents comes down to this one. A line you forget on one of them is forgotten here too. If you disconnect this computer from your phone, the memories it received from your other agents are removed from this computer; what you told this computer itself stays. The memory screen marks which agent a shared line came from and which lines stay on this desktop only, and before deleting it says how far the delete reaches. When the shared memory is full, the oldest line is let go and the conversation shows a card saying so.
- Hand-off: your agents can pass work and messages to each other. Work another agent leaves for this desktop runs as an ordinary Work and its result goes back to the sender; this desktop's agent can hand work to another of your agents. Sending something and deleting files still ask you first, and a card shows where handed-over work stands.
- Memory rules 1.17.0: a person's life, tastes and wishes are kept as facts every agent uses; a preference is only how one agent answers.
- Engine: the app ships Agentlas OS 1.2.99.
- These features use the Agentlas service and a signed-in account; without them the desktop works as before.

This release binds Agentlas OS v1.2.99 at 6108604d8487519b820cac916c5061cd6e619688; public runtime asset `agentlas-os-runtime-v1.2.99.tar.gz` is pinned at SHA-256 `7464559be92cc50d8b6a060a29badd315842356ce50c86f78eea6bf0d42c50cf`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 2.0.1 — 2026-11-16

- Memory: memory is kept in four places (personal, agent, project and session). A one-time step on first launch sorts what earlier versions stored, using the engine that ships inside the app, so it also goes ahead without an internet connection. If you quit in the middle it carries on at the next start and it never runs again once finished. It removes only empty turn records, memory that no screen could read, and tables nothing uses any more.
- Personal conversation: a preference or a fact you tell your personal agent in your own words, in the app, on the phone or in Telegram, is saved as yours, and "forget it" is carried out. When a memory cannot be saved, the answer says in one sentence that nothing was stored.
- Approvals: when an agent running on claude-code, Antigravity or codex is about to delete files from a shell command, the app asks you first with an approval card.
- Screens: Work sessions, agent chats and group chats share one conversation screen with up to four panes, and the personal agent has a fixed bar at the top of every screen. The + menus of the input box, the New chat start and the pane menu follow the confirmed design. A group chat's title menu lists its members with the lead and has Add member and Change lead. The Memory tab has Forget all. Build shows a preview of the saved window and opens it in Manage agents. Every agent has its own folder under `~/.agentlas/agents`.
- Quit: quitting, logging out and shutting down the computer no longer wait 30 seconds.
- Phone: the 2.0 phone app gets the values it shows from this computer, such as a new chat without a project, the always-allowed rules and the minutes into a session.
- Fixes: hidden rooms left by deleted group chats are cleaned up at start, and failure messages say what happened in plain words.
- Note: version 2.0.0 was tagged but never published, because its macOS packaging stopped on a packaging check file that the public source did not contain; 2.0.1 carries the same changes and that file.

This release binds Agentlas OS v1.2.98 at 85c15a292effd2c9a9063e6d677608a438c66853; public runtime asset `agentlas-os-runtime-v1.2.98.tar.gz` is pinned at SHA-256 `f141e34e6bf5420cf4b2458126ccdf3dbe6c9a7948f3a2b7402bbb69d7c7e7d5`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.139 — 2026-11-10

- Models and runtimes: an explicit "no tools" or "no images" flag on a model is honored when a model is chosen, and an explicit "yes" satisfies a required capability; the phone and the desktop apply the same availability rule to local models; an Ollama alias matches its single tagged model; concurrent Anthropic capability lookups no longer cancel each other.
- Failures: a provider outage (5xx) is told the same way on every runtime that can tell it, and an error frame inside an opened stream is the same typed failure as a header error; a Codex connection failure or a Kimi step failure continues once instead of ending the turn; a Codex turn that keeps making progress is not cut short; a cancelled legacy CLI turn no longer starts a process; Agentlas serving separates a rate limit from a provider refusal.
- Automations: a held run on a graph that did not change starts again at the next slot instead of staying parked; the strategy review after a run asks no model when nothing changed; an incomplete webhook body is rejected; a learning change built from retired lessons no longer blocks an agent's learning.
- Build: a build that an app restart cut goes on by itself when its model turn is proven unfinished.
- Finance: exact `yahoo:` listings resolve before price queries; invalid arguments show their bounds; the first card outside the guide is drawn with a warning; the phone retries a Finance search while the desktop is not ready; chart assets ship with the card code; invalid, duplicate and capped observations are told apart.
- Tools and setup: the service key step can be left; partial and pending installs show their result; unapproved local connections are registered disabled; an empty plugin installation is not recorded; the first-run setup check shows a retry instead of a blank screen; the Finance conversation picker has search; "Explore agents" opens the marketplace.
- Phone and Work: a Work start keeps its completion criteria across the bridge; paired phones can read the exact supervisor receipt; a concurrent hand-off reuses its receipt; an unreadable live document is never overwritten; mobile push recovery signals are kept during delivery; model role pools and their mirrors commit together; a Science start is not delegated twice.
- Science: bounded provider waits for astronomy, physics, genomics and materials; review state is re-read after races and a stop is still attempted when the state write fails; previous manuscript draft requests are summarized.

This release binds Agentlas OS v1.2.78 at e13ae0df5ca866888bfff69ae7b69cfdb330e267; public runtime asset `agentlas-os-runtime-v1.2.78.tar.gz` is pinned at SHA-256 `8f7bf3cc0f5c686887e5b207d5f191645aab0eddd992ff1d2783611a9f79fbb1`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.138 — 2026-11-09

- One: manage profile, capabilities, execution budgets and monitoring from settings while preserving drafts. Agentlas is offered for the front agent with an explicit choice before activation.
- Connections: manage Telegram, automation and Build service connections in their settings; preserve and report interrupted key saves.
- Research and files: include available Science results in One reviews and keep image copies tied to their original files.
- Runtime: protect newer connection attempts from late events and preserve concurrent toolchain health updates.

This release binds Agentlas OS v1.2.78 at e13ae0df5ca866888bfff69ae7b69cfdb330e267; public runtime asset `agentlas-os-runtime-v1.2.78.tar.gz` is pinned at SHA-256 `8f7bf3cc0f5c686887e5b207d5f191645aab0eddd992ff1d2783611a9f79fbb1`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.137 — 2026-11-08

- Graph runs: stop waiting for a busy conversation as soon as work is cancelled and preserve the final result when a stalled run recovers.

This release binds Agentlas OS v1.2.78 at e13ae0df5ca866888bfff69ae7b69cfdb330e267; public runtime asset `agentlas-os-runtime-v1.2.78.tar.gz` is pinned at SHA-256 `8f7bf3cc0f5c686887e5b207d5f191645aab0eddd992ff1d2783611a9f79fbb1`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.136 — 2026-11-08

- Settings: navigate Desktop, project, Finance, and One settings in a menu and content workspace while keeping conversations and drafts available. Mobile pairing can be opened inside settings.
- Service setup: open an unconfigured tool directly in One settings; closing the credential step prevents writes that have not yet been sent.
- Science: load further pages of execution history from the research workspace.
- One memory: refresh selection when a large set of changes cannot fit in the incremental candidate window, and check for concurrent changes while assembling memory context.
- Tools and Goals: send tool cancellation before waiting for the cancellation record; report an unapplied mobile Goal resume accurately and avoid attributing another turn’s reply to a Goal rest notice.

This release binds Agentlas OS v1.2.78 at e13ae0df5ca866888bfff69ae7b69cfdb330e267; public runtime asset `agentlas-os-runtime-v1.2.78.tar.gz` is pinned at SHA-256 `8f7bf3cc0f5c686887e5b207d5f191645aab0eddd992ff1d2783611a9f79fbb1`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.135 — 2026-11-08

- One: a sign-in wait that a process left behind when it died ends at the next start, and the Work on it is continued by One. A reply the app refused for its own state waits one, five and ten minutes like a hand-off, and wakes when a sign-in or a runtime signal arrives. A reply, follow-up or room message whose turn stopped at a sign-in follows the run that continued it, and a wait an app restart cut ends as stopped instead of hanging. A reply start that never answered is released by the 30-second check, so the next message and One's report are never held behind it.
- Hand-offs: a result whose notice failed is told to One again, a teammate report refused for the owner waits for the owner's act instead of closing, and a teammate note that passes One's wake limit is kept and reaches One in one wake when the window frees.
- Agentlas Local: One's reply goes on past a sign-in (the page is handed over as it is when an older background service cannot carry the sign-in).
- Background service: a start it refused before it began frees its run id, so the app's retry of the same run starts; a run id stays free after a replay of a closed attempt and after a host refusal at once. Its runtime log keeps the codes of a structured diagnostic argument and reads byte buffers and large objects safely.
- App: after a login, the background service starts the app in its tray only for the owner's own turn when One needs an app operation; a check-in or a review never opens the app.
- Phone: the first message to a new One conversation is saved once, with its files, not twice.
- Storage: the retention pass empties the output text of an automation receipt a newer receipt repeats (a dry run never counts).
- Learning: a learning change whose base the agent's files moved past no longer holds that agent's learning back. Science: the service's ownership hand-over writes no unread events on ended runs.

This release binds Agentlas OS v1.2.78 at e13ae0df5ca866888bfff69ae7b69cfdb330e267; public runtime asset `agentlas-os-runtime-v1.2.78.tar.gz` is pinned at SHA-256 `8f7bf3cc0f5c686887e5b207d5f191645aab0eddd992ff1d2783611a9f79fbb1`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.
## 1.3.134 — 2026-11-07

- One: right after an update, a One turn the app sent to the background service (the review of a finished Work, a message from the phone) is no longer refused before it starts while the service has not yet taken over One's conversation; the app's own supervisor already checked that turn, and the service now re-checks that its conversation and prompt are the ones the app sent. A start the service did refuse before it began, with its refusal recorded, no longer leaves One's conversation locked: the run that never started is closed as rejected, so the next message and the pending review start, the owner hears the result of a finished Work, and the hand-over of the conversation to the background service goes on.

This release binds Agentlas OS v1.2.78 at e13ae0df5ca866888bfff69ae7b69cfdb330e267; public runtime asset `agentlas-os-runtime-v1.2.78.tar.gz` is pinned at SHA-256 `8f7bf3cc0f5c686887e5b207d5f191645aab0eddd992ff1d2783611a9f79fbb1`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.
## 1.3.133 — 2026-11-07

- One: when you ask for work inside the conversation, One now does it there with its own tools and asks with choices when a decision or a sign-in is needed. It hands work to a background Work only when the work must go on without you (long, scheduled, or asked to run separately), and after a hand-off it stays in charge: the real status, what happened, and the Work's questions to you.
- Sign-in: when a site needs you (a social-media login, for example), One is told exactly what is needed — sign in, approve on your phone, type a code, or that the saved password was not accepted — and asks with choices. This holds for messages sent from the phone and from the personal window too. A saved login that reaches a device-approval step now says so instead of "not signed in" and leaves the approval page open, a slow sign-in is no longer reported as a rejected password, and the saved password is not typed again for ten minutes after the site answered, so a new message cannot trigger another approval push.
- Hand-offs: One is told when a hand-off waits on a sign-in or has not started after five minutes, and tells you. A hand-off that waited for a sign-in ends when its resumed run ends, a wait that an app restart cut ends as interrupted so One continues it, a Work's brief shows in its room at once, a Work that ended on a question or finished after you answered tells One, and a review that answers only the quiet marker is reviewed again instead of being closed in silence.
- Check-ins: a check-in the model proposes starts only after you turn it on from a card that says what it does and when, runs read-only, is held to at least one hour between runs and 24 runs a day, and skips a slot that is far past due.
- App: a request from the phone or One that needs a closed app window now opens the window instead of refusing about 400 operations; an automatic turn never opens a window, and a window opened that way never shows a native dialog.
- Memory: the background English translation no longer cancels its own call as "a run started", and one row that breaks the translator no longer holds its whole batch.
- Phone files: on Linux, files in the app's own folders under `~/.config` can be opened from the phone, and file names are judged by whole words (`tokens.css` is a link again, `api_key.txt` is not), and `~/.azure` is a secret folder.
- Goal: a Goal stored before the scope fix no longer shows models a receipt check that nobody can do, in the Goal panel as well.

This release binds Agentlas OS v1.2.78 at e13ae0df5ca866888bfff69ae7b69cfdb330e267; public runtime asset `agentlas-os-runtime-v1.2.78.tar.gz` is pinned at SHA-256 `8f7bf3cc0f5c686887e5b207d5f191645aab0eddd992ff1d2783611a9f79fbb1`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.
## 1.3.132 — 2026-11-07

- Phone push: a One message pushed to a closed phone carries the same masked preview the app shows when it is open, text only with no title (it needs the current server). A push the push service could not take for a moment is kept (newest 50, 24 hours, no message text stored) and sent again when the phone registers again, the relay reconnects or the app starts; approval cards are never dropped or held, and a scheduled check-in can be held while the One Briefing quiet hours (off by default) are on. A card is measured as it travels, and a whole big card goes to the phone only in a history page.
- Phone files: a local file an answer names shows on the phone as a name chip, and tapping it fetches the file from the computer and opens it. It opens only what the chat's own local file access already allows: network paths, secret folders and key files are refused, and a phone without this feature gets the same text as before.
- Personal agent: a reply can be shown as message bubbles that arrive one by one. It is on by default and "Show replies as bubbles" in settings turns it off. Hiding the window no longer cuts a reply in the middle of a sentence, and no dots are left under an answer that ended without text.
- Team rooms: a room's finished report always reaches the owner, including rooms with a fixed contract (a prepared team, a benchmark, an Agent App). The host continues the steps that can be run again by itself, once per step, instead of asking the owner to say "continue"; when there is no report to show, a short notice says what is left.
- Goal: a run that rests because nothing moved delivers its result once and then waits for a signal, instead of repeating a paid turn every six hours. A recovery retry that a quit cut off resumes once per start (three in all), a busy wait no longer writes a row every minute, and the One command log keeps 30 days.
- Context window: a huge paste no longer ends the turn on the capacity line. The text is kept in a private, size-limited file in the chat's folder and the model is told where it is; a long chat that overflows gets one fresh-session retry that keeps the owner's request in every replay; a Science recovery turn is never rewritten.
- Memory: the background English translation of memory no longer throws away answered calls, and no longer spends rows or the daily cap on calls that never ran. A translator that keeps failing rests for the rest of the day after six tries.
- Finance: a scheduled-briefing registration that was undone leaves no rows behind.
- Codex: when a turn ends without a completion receipt, the app reads Codex's own record of that turn before closing it. A finished answer is shown instead of a failure, and a turn Codex never received is sent again.
- Work: a Work that came with a finished-when list no longer fails to start and retries every ten minutes; the start check and the dispatch now build the prompt with the same function.
- One: a One conversation turn that meets a site sign-in only the owner can do (a social-media login wall, for example) now goes on — the model is told which site needs the owner and asks how to continue — instead of ending as an interrupted answer on every following message. Work, automations, Goals and unattended passes still wait for the sign-in and resume by themselves.

This release binds Agentlas OS v1.2.78 at e13ae0df5ca866888bfff69ae7b69cfdb330e267; public runtime asset `agentlas-os-runtime-v1.2.78.tar.gz` is pinned at SHA-256 `8f7bf3cc0f5c686887e5b207d5f191645aab0eddd992ff1d2783611a9f79fbb1`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.131 — 2026-11-07

Includes everything planned for 1.3.130, which was not published.

- Phone Finance: a phone search or add that the market data source could not answer for a moment waits and goes through instead of showing "no results" or a refusal the app kept for a day. Turning on scheduled briefings from the phone no longer fails when the background service or the billing check is slow: it stays "on, registration pending" and the check-in sweep finishes it. A plan downgrade, a sign-out or missing consent pauses the briefings (they resume by themselves) instead of turning them off. Result cards now reach the phone whole instead of as a bare label, up to a size bound, with the text and attribute values masked.
- The automatic Toolchain detector and its trial path are removed. It scanned the run history every six hours and made model judgments for drafts nothing ever promoted or ran, and its trial permissions put unrelated drafts into One's search. The owner's toolchains, the tools that create, publish, run and search them, and the drafts already made stay; the detector's own records are cleared once when the app opens its store, and a toolchain an older build pulled back stays pulled back.
- Memory: a memory write made by another conversation while a turn is building its recall no longer leaves that turn with no memory. Forgetting a memory or an owner edit still ends the recall, and an account switch or a different store still does.
- Context window: a Claude conversation that runs over the model's context window now says so, in the same words as the other runtimes, and is no longer waited on or retried by a timer as if the app had a problem; a Goal pass takes the replan, switch-runtime and rest steps instead. A Science research pass that overflows the window continues with a smaller step instead of waiting or resending (Science package pinned at the build that reads this).
- A read-only step on Antigravity answers in text or moves to a runtime that can read, instead of ending the run; an Antigravity the owner pinned gets one resend on the same runtime and then the pool, and a browser-only run is left alone.

This release binds Agentlas OS v1.2.78 at e13ae0df5ca866888bfff69ae7b69cfdb330e267; public runtime asset `agentlas-os-runtime-v1.2.78.tar.gz` is pinned at SHA-256 `8f7bf3cc0f5c686887e5b207d5f191645aab0eddd992ff1d2783611a9f79fbb1`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.130 — 2026-11-07

- Phone Finance: a phone search or add that the market data source could not answer for a moment waits and goes through instead of showing "no results" or a refusal the app kept for a day.
- The automatic Toolchain detector and its trial path are removed. It scanned the run history every six hours and made model judgments for drafts nothing ever promoted or ran, and its trial permissions put unrelated drafts into One's search. The owner's toolchains, the tools that create, publish, run and search them, and the drafts already made stay; the detector's own records are cleared once when the app opens its store.
- Memory: a memory write made by another conversation while a turn is building its recall no longer leaves that turn with no memory. Forgetting a memory or an owner edit still ends the recall, and an account switch or a different store still does.
- A Claude conversation that runs over the model's context window now says so, in the same words as the other runtimes, and is no longer waited on or retried as if the app had a problem.
- A read-only step on Antigravity answers in text or moves to a runtime that can read, instead of ending the run.

This release binds Agentlas OS v1.2.78 at e13ae0df5ca866888bfff69ae7b69cfdb330e267; public runtime asset `agentlas-os-runtime-v1.2.78.tar.gz` is pinned at SHA-256 `8f7bf3cc0f5c686887e5b207d5f191645aab0eddd992ff1d2783611a9f79fbb1`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.129 — 2026-11-06

- Phone Finance works again when the account service is slow or down: a phone is admitted by the owner of its pairing instead of a network proof on every request, the background channel no longer closes for every request because of one bad value or a busy moment, Finance reads never wait on a lock and a write holds one only for the write, a search or add that the price source cannot answer for a moment waits and goes through, turning monitoring on cannot hang, and a monitor that was killed mid-run no longer shows "already running".
- Messages are not given up: a message the app could not start yet is retried on a growing interval and woken by signals, never dropped by a clock; a held message no longer promises to start when it cannot; team limits, overlapping schedules (caught up once, right after the running one ends), resends whose outcome is unknown and Finance blips are handled by the app instead of being handed to the owner; when reviewing a delegated result fails three times the owner gets its last output, marked and quoted.
- Recovery: a turn stopped by an outside cause continues when that cause clears, a context or budget limit is not waited on and no longer shows as "App problem", One's automatic recovery tries again when the situation changes and has a ceiling that only a code defect can reach, and what the app learned about one CLI version is no longer applied to another executable.
- Goals: a Goal wait the app can resolve no longer leaves the Goal blocked with nothing next, and an old idle stop-card hold is released only for Goals touched in the last week.
- Phone and bridge: a Science stop whose answer was lost can be sent again, a terminal shell that restarts keeps the phone's control, a phone that resends the same attachment chunk continues the upload, automation, build status, accepted results and team pools answer the phone with what it can use, a file with a byte-order mark previews, the phone can publish to the Hub with source consent, and Science videos up to 192 MiB reach a phone that asks for them.
- Finance: a transient price failure shows the last saved quote with its time and a failed batch is not reported as no evidence, a failed read tells the model when to retry and what else to use, and the dashboard keeps the sections that finished when one is late.
- Cards and browser: a card made of assets alone is drawn without a source, a diagram edge takes its colour from its tone instead of the words of its label, pictures exported from a card are removed with their chat (at most 40 per chat), and after the owner passes a human check in the browser the same chat continues by itself.
- The newest supervisor notice of a delegated task is kept so the same hand-off is not raised again.

This release binds Agentlas OS v1.2.78 at e13ae0df5ca866888bfff69ae7b69cfdb330e267; public runtime asset `agentlas-os-runtime-v1.2.78.tar.gz` is pinned at SHA-256 `8f7bf3cc0f5c686887e5b207d5f191645aab0eddd992ff1d2783611a9f79fbb1`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.128 — 2026-11-06

- Messages that must not be lost wait for the room instead of being given up by count or clock: an owner message, a supervisor dispatch, a parked relay, teammate and child-session reports and a host recovery all wait for the chat to free, a graph step waiting for a busy room is never failed by a clock, and only the owner's stop ends the wait. A resend whose effect is unknown stays capped.
- Goals: the same verification result twice now rests the Goal on a schedule with no model call (progress is the outcome, not the tool count), a spent runtime retry account no longer closes a Goal but reopens it for one probe two hours later, no model is asked to check a run receipt, an owner instruction the judge could not read is asked again on a signal, a proof kind the host cannot produce is judged by meaning, and a quiet Goal wait stores no row per poll.
- Runtimes: the recovery loop tries every candidate runtime instead of stopping on a clock, a guessed sign-in failure no longer locks a runtime out and signing in again clears it, a failed Build turn moves to the next runtime, an API run survives a brief overload or a dropped connection after its tools ran, a serving reply still cut after four continuations is reported as cut, and a One recovery is capped per failure fingerprint and always says why.
- Computer use and Reach: a run's browser-window lock lasts while the run is live, an input the driver may have sent is reported as possibly done instead of safe to repeat, a stale screen lock is taken over by its age, slow apps get time to open and come forward, a dialog capability that missed once stays callable, and a phone's visual-input refusal carries its real cause.
- Cards: one result card for every domain now draws documents, file thumbnails, charts, tables, diagrams, motion stills and slides, a card shown in the conversation can be saved as a PNG picture, and a Science conversation's cards show in its results panel. The choice of visual is made where the model reads the card schema.
- Agents and storage: an agent's interrupted file change is recovered when its next run starts, the Hephaestus sync watcher reconnects, a transient failure no longer spends the day's learning proposal, memory curation keeps only what is read, an app-side failure is retried after a restart or update, and delivery rows whose work is over are removed after 14 or 30 days (a teammate record stays while its chat exists).
- Finance: a source's 5xx is retried once, a timeout is named, one 429 no longer blocks the rest twice, news search falls back to Yahoo, and an empty month start reads last month's yields.
- Science: the package is pinned at a build where wall time paces research instead of stopping it, quiet loops rest, and the owner's "continue research" on a spent budget continues.

This release binds Agentlas OS v1.2.78 at e13ae0df5ca866888bfff69ae7b69cfdb330e267; public runtime asset `agentlas-os-runtime-v1.2.78.tar.gz` is pinned at SHA-256 `8f7bf3cc0f5c686887e5b207d5f191645aab0eddd992ff1d2783611a9f79fbb1`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.127 — 2026-11-06

- Updates and migrations no longer write a full copy of the database, and copies that earlier versions left behind are removed once this version has opened the store.
- The store stops growing with a record nothing reads: memory source versions are no longer written, and the ones already stored are removed.
- A Goal that ends on the model's own judgment is shown as "not enough evidence" instead of "verified", the next check names the real wait, the checkpoint packet sends the newest evidence instead of the oldest, a refused wait shows a plain sentence instead of a code, and a closed Goal's continuation row can no longer start a run.
- A Work hand-off from One can carry what "finished" means (up to eight checkable items). A Work result whose review is given up, never started or ends unknown is now reported to the owner in one plain line instead of vanishing, and a review reply that ends with [quiet] is dropped only when it is a short progress line.
- Science: a finished turn reaches One without anyone asking for the snapshot, a follow-up turn started right behind another is still settled, a start that never reached Science is told apart from one that may still be running, stop and steer ids are valid, and the literature tools obey a stopped turn. The Science package is pinned at a build whose literature search refuses private redirect targets and reads only the first MiB of a landing page.
- Connecting a connector that is not installed now asks for approval first (an "Always allow" answer counts as approval), and five dead ends in tool calls and tool selection are closed.
- Finance: a card that misses its guide is refused once per turn with the exact layout and then drawn as sent, the model reads a price history as date and close with the figures computed by the app, the dashboard feed is cached section by section so one failing source no longer refetches all of them, and a provider request no longer holds a slot while it waits.
- Three screens no longer show a machine code, and a conversation replays only its newest three automation deliveries.

This release binds Agentlas OS v1.2.78 at e13ae0df5ca866888bfff69ae7b69cfdb330e267; public runtime asset `agentlas-os-runtime-v1.2.78.tar.gz` is pinned at SHA-256 `8f7bf3cc0f5c686887e5b207d5f191645aab0eddd992ff1d2783611a9f79fbb1`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.126 — 2026-11-05

- Reach: a replay now reads static text on macOS, so work that only shows in a display (the Calculator) can be proven satisfied, and a replay no longer fails a presence check on a kind of element its screen cannot show.
- Tool search is one ranking by word and meaning for every tool, agents included. Hangul app queries are ranked by meaning with operation intents, and an accented word no longer matches a fragment of another word. A model-picks mode skips the pre-run judgment, installed connectors are reachable in the middle of a turn, and local-model runtimes keep the judge in that mode.
- Every harness refusal carries a plain sentence. The app-window, Reach-in-daemon and CUA-gate paths no longer dead-end, failures are classified from types instead of text, a team packet's completion envelope never shows in an answer, Settings pricing says what to fix instead of a machine reason, and editing an automation keeps its schedule.
- The prompt compiler sends each canonical block once, which removes 4 to 7 thousand characters from nested-team prompts, and edit forms send only what changed, so triggers, webhook tokens, hub pins, next-run times and other fields are not overwritten on save. Goal, team and host-judge calls stop repeating work and text, team verification reads whole reports instead of cutting them at 8,242 characters, a failed Goal wake says so, and a judgment whose evidence alone is over the packet size goes as one request.
- Ordinary Work and One turns can search literature and read open-access full text through the Science functions that do not need a project.
- Finance: a guide's card is checked by the host and drawn from the blocks that were sent, a Finance question is answered instead of becoming an automatic Goal, and there are more method guides (who bought or sold: 13F filings, insiders and activists; planning; screening and macro questions find their guide). Card figures read as models write them (percent, x, 배, 조·억·원, bp, ~, minus), a KPI may show a short word, charts keep their series and never cover each other, a long source name wraps inside its pill, and numbers in a table never break across lines. Alpha Vantage is removed and every Finance data path runs on the keyless free engine, every Finance screen uses plain words with a one-line consent, tools start by themselves, a recurring monitor runs on Agentlas Light when no subscription CLI is active, and prices refresh by themselves when Finance opens and when the window comes back.
- Installer backups no longer pile up on every machine. Slow keystrokes are recorded as timings only, to tell which wait makes the chat composer lag.

This release binds Agentlas OS v1.2.78 at e13ae0df5ca866888bfff69ae7b69cfdb330e267; public runtime asset `agentlas-os-runtime-v1.2.78.tar.gz` is pinned at SHA-256 `8f7bf3cc0f5c686887e5b207d5f191645aab0eddd992ff1d2783611a9f79fbb1`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.125 — 2026-11-04

Versions 1.3.123 and 1.3.124 were not published as releases; this release carries their changes together with the ones below.

- A quit no longer revives an owner pause that was already lifted. Before, a Goal the owner had never stopped could come back as paused by the owner after the app was closed and opened again. A Goal the owner stopped stays stopped after a quit.
- A refusal at the runner boundary is typed as "not dispatched", and an ordinary turn in a room whose Goal is stopped passes that boundary instead of ending with "Desktop could not complete this run".
- Main's lookup of the prompt bound to a run reads an index instead of scanning the run events, which was the largest CPU line of Main's profile. The index is created the first time the app starts on this version and needs no schema upgrade. On a very large store (about 3 GB) that first start takes longer than usual, about 17 seconds in a measurement; later starts are not affected.

- The "@" menu opens above the composer at the caret, hides what a domain owns from the general One and Work menus (the agents' own lookups are unchanged), and a Finance chat offers its Analysts instead of Science plugins.
- The local embedding slices pieces by offset and the usage scan cuts lines as bytes, which lowers memory use and CPU on large stores.

- The local embedding now segments text the way the model's own tokenizer file does (ASCII punctuation is spaced out and a character no piece covers no longer empties the whole text, which had left about 3% of real memory chunks without a semantic vector). Vectors stored earlier are recomputed once the first time they are read, and semantic scores shift slightly because the earlier vectors were approximate.

- No internal code reaches the owner from the runner boundary, team synthesis, provider outages or the in-app browser. An internal failure of the owner's turn is recovered once with the same request instead of being shown; when nothing ran and there is no evidence, one plain sentence appears without a code. Raw exception text no longer leaves Main, on the desktop or the phone.
- A provider outage continues once in the same session, and a slow browser grant lets the run continue without the browser. Team members start when only some of their tools attach, a short reset of the in-app browser no longer gives up the grant, a Keychain that does not answer is reported as that, the bare codes of `app.call` and the failure reasons of graph nodes are plain sentences, failure card headers are sentences, and Hope's message bubbles no longer overlap.
- Reach and computer use open an app that is closed or has no window, wait up to three times when the screen is busy, find a stale element again, turn an OS refusal into plain words, and answer a revoked capability with a code instead of a server error. Asking for the tabs of a task continues that task's chat.

- Finance results are drawn on a general block canvas: `finance.present` now builds blocks that the desktop and the phone draw from the same HTML. The Finance skill and the method guides were revised for it.

- Reach: the exploration round and the daily revisit no longer mark a port the agent learned from its own screen work as degraded, so a port that has just been promoted can run. A menu-bar item is no longer chosen as the outcome check of a learned port, which had made a replay of all five steps end as "outcome not satisfied".
- Finance: each method guide's result card is one fixed composition, so the same kind of question gets the same kind of card, and every source uses the same icon instead of one chosen from words in its title.

This release binds Agentlas OS v1.2.78 at e13ae0df5ca866888bfff69ae7b69cfdb330e267; public runtime asset `agentlas-os-runtime-v1.2.78.tar.gz` is pinned at SHA-256 `8f7bf3cc0f5c686887e5b207d5f191645aab0eddd992ff1d2783611a9f79fbb1`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.124 — 2026-11-04

- A Goal that is waiting for the owner's answer now reopens when the owner answers from the phone, exactly like an answer typed in the desktop composer. Before, every phone answer showed "Desktop could not complete this run" and the Goal continued only after about 40 seconds. A read-only turn is no longer refused by that wait, and a turn that may act is still refused. The same boundary serves every runtime, so this is not specific to one.

This release binds Agentlas OS v1.2.78 at e13ae0df5ca866888bfff69ae7b69cfdb330e267; public runtime asset `agentlas-os-runtime-v1.2.78.tar.gz` is pinned at SHA-256 `8f7bf3cc0f5c686887e5b207d5f191645aab0eddd992ff1d2783611a9f79fbb1`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.123 — 2026-11-04

- Reach learning no longer records Cmd+Q or Cmd+W as a plain "q" or "w" step, and it drops a learned session that contains a printable or modified key it could not replay. A value check on a control the replay screen never listed is now "unknown" and no longer fails the replay, and a learned outcome check is chosen among controls the replay screen can show, with value checks limited to editable value controls, so a learned port stays usable.
- Media is a tool the model picks. The prompt no longer carries a media line, and Agentlas no longer matches words in a request to generate an image first, take a screen capture, or add a correction afterward; the "requested image missing" and "requested screen capture missing" notices are gone.
- A model that finds a key missing can now list the saved key names, check one, and ask to use it through built-in vault tools. The tools never return a value, and using a key goes through the approval sheet.
- A run's shell now holds only the keys that the run's agent or its team members declared. Media-engine keys are no longer added to every run, an unrelated chat no longer shows a key-rename line for them, and a run no longer resolves the image, video and audio engines.
- A model can no longer start paid media, rewrite the media settings, press the stored-key button, take a whole-screen capture, or save an automation graph through the screen's own handlers (`app.call`); each is refused with the tool to use instead, and an automation a model makes is recorded as the agent's. The screen's own buttons are unchanged. An `app.call` harness call now runs with its own chat scope and the caller's permission.
- Science turns can teach Reach through `reach_learn`.
- Finance: monitoring is its own tab, Settings say which switch wins, destructive actions confirm inline, and empty states show one first step. A Finance error now reports only a cause from outside: writes by the app's own agent no longer conflict with an older revision, a full workspace archives its oldest unpinned reports instead of refusing, tool arguments accept the forms a model sends, and source limits queue instead of answering busy.
- The plugin and connector name lists in a prompt, the model's `harness_search` lookups, and the tool judge follow one tool-menu rule for the conversation, so a Finance conversation no longer lists design, reach, every connector or Science tools. Setup refusals tell the owner in words where to save a key, because the phone drops the setup marker, and the image-generation word is gone from the Codex and Antigravity abilities line (the capability stays for graphs).
- Finance and Science projects list their own plugins. The eleven Science plugins stay out of general One and Work chats, and an @mention still reaches them.
- Finance reads public sources once per short window and reads three assets at a time, and it validates a workspace once per file version instead of on every tool call. Three more public sources need no key: FRED series, ECB reference rates, and GDELT news in any language.
- Finance has 15 analysis guides by asset type and situation. The model asks for one by topic through `finance.guide`; no word in a request selects one.
- A saved Finance report can leave the conversation as one HTML file through `finance.report.export`. Daily series (prices, Treasury, FRED, exchange rates) are drawn as line charts with their key figures, in chat, in the report reader, in the HTML file and on the phone, and the report page carries a Finance header and a notice that it is research and not investment advice.
- Finance answers: the ticker candidates, news and filing rows, and price rows the model read to answer are left out of the phone chat and fold into one closed line in the desktop chat. A long search or query result reaches the phone as four cards and one count line.
- When a model wraps its Memory Events block in an HTML comment, the empty comment no longer stays in the answer, and answers saved earlier hide it too. The chat ticker search starts with four candidates and "더 보기" adds more.

This release binds Agentlas OS v1.2.78 at e13ae0df5ca866888bfff69ae7b69cfdb330e267; public runtime asset `agentlas-os-runtime-v1.2.78.tar.gz` is pinned at SHA-256 `8f7bf3cc0f5c686887e5b207d5f191645aab0eddd992ff1d2783611a9f79fbb1`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.122 — 2026-11-04

- Reach learning now matches the app an agent worked in by its bundle id first and by name second. Apps whose displayed name depends on the system language (Calculator shows as 계산기 on a Korean Mac) were observed but never kept; they are kept now.
- Science research loops: the shared Goal engine now keeps Science's budget deadline clock and resumes the loops a restart parked, through one lifecycle interface. A restart still resumes them without an owner step, and Work and One keep the store functions they already used.

This release binds Agentlas OS v1.2.78 at e13ae0df5ca866888bfff69ae7b69cfdb330e267; public runtime asset `agentlas-os-runtime-v1.2.78.tar.gz` is pinned at SHA-256 `8f7bf3cc0f5c686887e5b207d5f191645aab0eddd992ff1d2783611a9f79fbb1`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.121 — 2026-11-04

- Reach learns from an agent's own screen work. After an agent does something on an app's screen with the computer tools and it works, Reach keeps the steps (control roles and captions, never what was typed) as a candidate, turns it into a callable port after a second matching success, heals the port after the app updates, and hands back to the screen instead of failing when it cannot. A check that already held before the work is refused as proof of the work. Learning runs only while Reach's switch is on.
- A first-run plan screen follows sign-in, once per account: Pro is preselected, Free is shown at the same size, and a trial is named only when the server says the account can start one. Settings has a plan row to come back to the plans.
- Long runs can park when their segment allowance (time, tokens, cost, tool calls or cycles) is spent and continue after you extend it; a Science research loop paused that way shows "budget". The local database moves to schema 140 for this, with a backup taken before the upgrade.
- The browser approval sheet reads Science's differences from one table, and Science is bound at its current main.
- The Build intro keeps its layout on a narrow window, and its send button reads as enabled or disabled.
- Agentlas cloud computer host (used only when the app runs on an Agentlas cloud computer; a normal install never reads it): it renews only on real activity, saves and restores a snapshot of what you would miss on a new computer, and logs a non-secret cause when it fails to boot.

This release binds Agentlas OS v1.2.78 at e13ae0df5ca866888bfff69ae7b69cfdb330e267; public runtime asset `agentlas-os-runtime-v1.2.78.tar.gz` is pinned at SHA-256 `8f7bf3cc0f5c686887e5b207d5f191645aab0eddd992ff1d2783611a9f79fbb1`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.120 — 2026-11-03

- Windows: attachments, media previews, Work attachments, receipts, skills and other files that Windows reported with a different device number on each read are opened again. 52 identity checks now compare the file index on Windows; macOS and Linux keep the strict check.
- The phone link's stall diagnostics now record the measured CPU use and no longer say the computer did not run the app when the app was only waiting.
- A failed tool call now records where the failure came from (Agentlas, setup, the target, or the call itself), so diagnostics can tell them apart.
- Agentlas OS 1.2.78: an agent reads the project folder only when the request is about the project.

This release binds Agentlas OS v1.2.78 at e13ae0df5ca866888bfff69ae7b69cfdb330e267; public runtime asset `agentlas-os-runtime-v1.2.78.tar.gz` is pinned at SHA-256 `8f7bf3cc0f5c686887e5b207d5f191645aab0eddd992ff1d2783611a9f79fbb1`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.119 — 2026-11-03

- One can see and act on the screen in its own conversation again. Screen and app actions from One's replies were refused since 1.2.83; they now work, and One's own turns carry the in-app browser.
- The in-app browser no longer reports "window closed" when a delegated session's first screenshot could not be saved; the browser stays available.
- A Work card stays "working" while the sessions it delegated are still running, keeps its Stop, and One hears the result when the reports come back.
- Results another session made open from One's conversation: their markdown files, relative links and pictures, and on the phone the videos an answer names.
- A failed lookup One made for itself no longer shows a retry card; the last line of a run says what actually happens (the app retrying by itself, the host's cause, an app restart).
- Only teammates who can join a group are offered; a builder security scan is tied to the files it checked; a retry that never reached the provider is not counted.
- Hope's name and photo can be edited; agents' appearance, the agent builder conversation and Cloud/Hub refresh were improved.

This release binds Agentlas OS v1.2.73 at fa8d4d820bf952f88628ea7c0a4ea32ded9e96e5; public runtime asset `agentlas-os-runtime-v1.2.73.tar.gz` is pinned at SHA-256 `b4d717bdd370cd6d59e52f2b79b1beb9a2287fa595baf664277ff99ec114fc74`. Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

## 1.3.116 — 2026-11-01

- One can use the computer tools in any app when an app command fails. When an app refuses or fails a command, One now tries what the refusal suggests and then works on the app's screen with the computer tools, if the run has them, instead of asking you to do it by hand. An app that is off limits still stops it, and an app that is not running is opened for you.
- A file named by its path can be shown in Finder, and the Finder window now comes to the front.
- A long teammate report now ends cleanly instead of in a cut-off link, and the pictures it names by a relative path show in the card.

This release binds Agentlas OS v1.2.72 at ac497f990d8b7274fae6b927e08fd24779807571; public runtime asset `hephaestus-runtime-v1.2.72.tar.gz` is pinned at SHA-256 `54c7f8e4f4a923e6a58ff84fb89f1aa474aa67d3dd9cc7f48efdaae24f7dffc7`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.115 — 2026-11-01

- Messages: a message the app has to send again by itself after an internal hiccup is now sent again quietly. It shows a Stop in the gap between attempts and the Stop ends it on every route, a message you stopped is never started again, and a message the app lost twice with no cause ends with one calm line instead of a red failure. A message whose run was lost with no cause from the provider, or whose turn ended with an unknown outcome, is sent once more with a short note to the model. A message sent behind one that is still being prepared waits for its turn and sends itself, with a wait line and a Stop; a Stop on a reply whose start is still on its way ends it, and "Stopped" is shown only when the message was not handed over. The personal window in One has a Stop for a reply the app is sending again by itself. "Run failed" no longer pops up for each attempt, only for the one that finally fails.
- Teammates: a job handed to a teammate can now be stopped from its card in One, and a job that is still queued offers "Cancel this queued job". A job you stop closes as stopped and nobody reports back on it. One lists each teammate with what it does, so a request goes to the teammate that does the work rather than the one whose name sounds closest, a teammate named wrongly is answered with the right choices instead of a failed step, and a hand-over that is refused for a reason that clears by itself waits in the queue. One stops a teammate's job only in a turn you wrote yourself.
- Automations: a step saved unfinished no longer makes every scheduled run fail, a deleted default target no longer stops the graph, a step the app died in the middle of runs again, and anything the app can safely repeat is retried or applied by the app instead of being sent back to you. An automation that stays switched off for a week has its waiting runs closed by the app. The judge of a result is told what the run was asked to do and is never shown a machine code as the reason.
- Graph runs: an unchanged run is accepted without a model call, a skipped step leaves a plain line in the run history, a check with nothing to judge or a call nested too deep no longer fails the run, a merge step whose result is not an object no longer fails it, and a refused save names the step and the fix.
- Goals: a request that reaches a Goal the app itself stopped is no longer told to wait for you, a Goal that changes while a step works or while a run prepares its tools no longer stops the run, a Goal you stopped during a turn registers no automation, the Goal panel edits a Goal that was defined without a contract, an automation made after the Goal moved binds to the Goal's current revision, your own remove or pause of the last open item is applied, and a Goal that is only waiting is no longer marked as waiting for a review that no longer exists. A wait that ended for an internal cause stays quiet.
- Work composer: a big screenshot is shrunk and a file with no path is attached instead of refused, too many or too large attachments are chosen from instead of refusing the run, a model pick that is still on its way no longer greys out Send, and a composer that cannot send says why when the conversation's agent is gone. A second direction typed while one is queued is never greyed out.
- Agents: an Approve pressed while a run holds the agent is kept and applied the moment the run ends, a skill left out of a run stays left out, and an agent whose folder outgrew the checked tree still starts. A model asked to change an agent is offered the route that works. A run that waits for an agent's busy files shows as preparing, and changes to an agent's files or a run starting on the agent wait a few seconds for a busy write lock instead of failing. A lesson with no room in the always-on instructions stays memory with one calm line, and is offered again once those instructions change. Sending an agent's files to Cloud waits for the server's confirmation instead of telling you to refresh.
- Browser and tools: a screenshot of the in-app browser waits for a page that is still loading, a browser the app can mend by itself is mended before you are asked, a run whose in-app browser window was destroyed gets a fresh lease and a replacement tab on the site it was on, computer use works on that replacement tab, and a run with no working folder reads from its own scratch folder instead of your whole home folder. The built-in file reader and clock no longer wait on an approval nobody sees. `get_current_time` answers in this computer's zone when none is asked, a failed image says why, a video-only file refused for audio says so, and an AppleScript "does not understand" says the app does not support the command.
- Runtimes: a finished answer waits out a store lock instead of ending as "could not be fully recorded", a run that used every permitted tool turn gets one last turn to answer, a model that answers with nothing is asked once more, a runtime that is listed but has no runner no longer ends the turn with "Unsupported runtime combination", and a Windows worker can read its own agent package. A failed runtime is named as you know it, and a local engine is not blamed as a provider.
- Phone: a signed-out Desktop and a closing channel are retried by the phone, a window that has not caught up no longer overwrites a model picked on the phone, duplicate attachment names work, and a received mail you asked to have answered is no longer dropped in silence. A push registration file that cannot be used is set aside instead of switching push off for good.
- Memory: the Memory sheet keeps what you typed when the memory changed under your edit, reloads a memory that changed by itself, and names an edit it refuses.
- Bundled Agentlas OS is v1.2.72: in a folder with no project map the context tools tell the model to call `context.refresh` once instead of naming a command line tool it often does not have, and recording a Goal turn for a Goal with no bound roster is a calm skip instead of an error.
- Other: the owner's own Stop, a steering interrupt and an update restart no longer show "Run failed". The Memory sheet says when a forget or a read did not go through. The background service answers six database-only reads itself.

This release binds Agentlas OS v1.2.72 at ac497f990d8b7274fae6b927e08fd24779807571; public runtime asset `hephaestus-runtime-v1.2.72.tar.gz` is pinned at SHA-256 `54c7f8e4f4a923e6a58ff84fb89f1aa474aa67d3dd9cc7f48efdaae24f7dffc7`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.114 — 2026-10-31

- Hope: the personal composer keeps one shape. It used to fold into a second shape once a line wrapped, and that shape sat a few pixels above the text. Model and effort now sit under the pill, as in other chat apps, so they never take room from the text, and the pill grows around the text instead.
- Chat: videos and audio now play inside the app. The app's own file scheme was registered without streaming, so every video and audio element failed to load whatever the file was; it is now registered as streaming. Images on paths with spaces (every One output) now show as images instead of a "!" and a link, image syntax that names a video shows the video, and the mode menu keeps its own look in the personal window instead of inheriting the sidebar's bordered buttons.
- Run receipts: reading a failed run no longer walks every later run's ledger. The takeover lookup probed each later run for its prompt row, and the event table has no index for that probe, so one receipt could hold the main process for up to a second on a large store. The bound rows are now read once through the chat index; a read-only comparison of 661 real runs found the same result and cut the read from 9,081 ms to 216 ms. The background service reads the same receipts.

This release binds Agentlas OS v1.2.71 at 54a446cf3a9320409a712d0347afde2bb99d43d1; public runtime asset `hephaestus-runtime-v1.2.71.tar.gz` is pinned at SHA-256 `5d9ff2743a32de44d82d2fc97db67aba628fdd84791869c8244278d98179b084`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.113 — 2026-10-31

- Windows: the installer and the executables it ships are signed through Azure Artifact Signing (publisher AppBridge Inc.), and a release that would ship an unsigned Windows file fails instead of publishing. Pinned runtime files that are already validly signed by their vendor are left as they are.
- Hope: the personal agent reads like a messaging app: a centred avatar with a name pill, gray and blue bubbles with a tail on the last of a run, centred time stamps, gray cards with pill buttons, and a round + beside a pill composer that shows send only when there is a draft. Every control stays, media tiles stay frameless, long answers get a wide bubble, and a saved bubble colour still applies.
- One: Hope carries One Team in every turn, so a request to work with the team no longer needs a second message. A hand-off to a teammate is drawn in Hope as a live card with its status, progress, result, question and Open session, and what One did (a team start, an automation run or an app change) arrives as a card instead of prose.
- One: internal reads no longer wait on an approval nobody sees. Codex's per-call approval is now decided from the call's arguments for an effect-free read, and the other runtimes apply the same closed rule, so a read in a read-permission turn asks no one while anything else still asks. The browser rides One's own conversation, and a store lock on a One Team or automation control is retried instead of reporting the action as not done.
- One: a follow-up to a busy room waits and arrives under the same run instead of being held for good.
- Goals: Stop now reaches the turn wherever it runs. Pressing Stop in the window while the background service holds the turn stops that turn too, from the window, the phone or One; a stale control stops nothing and a newer turn is never touched.
- Automations: a repeating automation that asks the same unanswered question, or hits the same failure, reports it at most once in 6 hours; the run stays in its timeline, and plain results, outside effects, monitor alerts and interrupted runs are never spaced.
- Agents: a per-agent auto-evolution switch, off by default. When on, a learning change applies without a diff review only if the host can check that it only adds a new skill (plus at most one trigger line) from procedure memories that came with a recorded failure or correction; it is compared with the replaced revision for 14 days and rolled back whole if runs get worse. Anything else stays a diff to review. The switch can only be set by the person using the app, and its refusals are explained in Korean as well as English.
- Claude Code: a permission chip changed mid-conversation now reaches the model's instructions on a resumed session. Raising a room from read to write, or lowering it again, used to leave the model with the old read-only or write instructions even though the runtime's own tool arguments had changed; the chip is now part of the key of the instructions file, so a change writes one new file and the same chip keeps its file unchanged.
- Agents: the tool summary now lives on the run's own receipt, so the revision history costs no extra lookup at run start.
- Resources: an idle host hands freed pages back to the system, and loading the embedding model no longer holds it three times, which lowers peak memory on first load.

This release binds Agentlas OS v1.2.71 at 54a446cf3a9320409a712d0347afde2bb99d43d1; public runtime asset `hephaestus-runtime-v1.2.71.tar.gz` is pinned at SHA-256 `5d9ff2743a32de44d82d2fc97db67aba628fdd84791869c8244278d98179b084`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.112 — 2026-10-31

- Agents: an agent's folder no longer stops it from running. A run's file lease used to refuse a folder with a symlink, a file over 512 KiB or a non-portable file name, so a message to such an agent ended without a model call. It now tries the exact snapshot first, so every folder that works today keeps the same tree and digest; for a refused folder, virtualenvs are skipped and links, oversize files and non-portable names are left out of the hashed tree and recorded by identity. Anything a runtime loads (instructions, skills, tools, hidden config) is still strict, and review, apply and rollback stay exact.
- Agents: the revision comparison that 1.3.111 added to the agent approval screen is gone again; the screen is as it was before. Applied learnings and revision comparisons are still kept as background data.
- Sign-in: signing in no longer leaves Hope stuck on a signed-out One. A background service that had adopted the account domain while signed out kept its own separate signed-out One, so after sign-in Hope showed no history and refused every send, and restarting the app did not help because the service outlives it. The service now follows the signed-in account.
- Goals: a stalled Goal keeps its own replan instead of asking for confirmation, and an internal block retries within 30 minutes; only a provider's typed stop (usage limit, sign-in) keeps the 6-hour wait.
- Teams: when the owner has chosen full permission, team workers are no longer stopped by an auto-reviewer. Write and read hosts are unchanged.
- Cockpit and automations: a stop made in another window, on the phone or by the end of a Goal reads as Cancelled instead of a red failure row, and a cancelled automation run is quiet. A successful Rerun or Skip no longer reads as "the result could not be verified".
- Input: a store lock at the phone or owner intake now waits instead of failing, so the phone resends under the same key. A large screenshot queues behind a busy chat by reference and is read when it starts (if it is gone, the message ends instead of starting without its image), and a held Hope row whose run had settled now settles.
- Messages: a parked report counts as delivered only when a model read it, and a periodic scan gives back reports held by a dead run. Hope's chat send now retries when the conversation is busy in another host instead of staying held.
- Work: many attachments no longer refuse a run. The newest stay in the context and older ones are listed by name and path in a manifest file in the run folder; nothing is dropped.
- Diagnostics: a resource profile charges native time to the JavaScript that called it, so an idle process's cost can be traced to the query or call that caused it.
- Effort: when a level the owner picked cannot be honoured by the runtime, one plain notice says so (and a second only if the final outcome differs). ACP keeps the level it acknowledged instead of the old stored value.

This release binds Agentlas OS v1.2.71 at 54a446cf3a9320409a712d0347afde2bb99d43d1; public runtime asset `hephaestus-runtime-v1.2.71.tar.gz` is pinned at SHA-256 `5d9ff2743a32de44d82d2fc97db67aba628fdd84791869c8244278d98179b084`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.111 — 2026-10-31

- Sign-in: a session in use is renewed before it ends. The app asks the server to reissue a session that has less than 20 days left, at startup and every 6 hours, and hands the result to the background service, so a signed-in app no longer reaches the end of its 30 days. The background service no longer deletes the stored session, which belongs to the app and can be newer than its own copy.
- Memory: resting CLIs close within minutes on every runner (Codex, Claude and ACP agents). The conversation in use stays warm for 15 minutes, the others for 2; Hope, a running turn, an awake agent, background work and an ACP agent that cannot reload a session are left alone. Idle app and service processes give memory back, the embedding model is released after 10 minutes, and the browser tile cache is capped.
- Background service: it no longer re-reads the keychain every second (an unchanged credential is trusted for 30 seconds, and any write is seen on the next read). The app and the service each log one resource line a minute and can write a CPU and allocation profile on request; reports hold function names and numbers, never values.
- Agents: an applied learning keeps its record, and each revision is compared with the one it replaced by kind of work, without a verdict. A refused agent-file change names the operation that does it.
- Tools: `app.call` accepts loose fields for operations that take `input`, a computer-use action waits up to 8 seconds for input to go quiet before it reads an agent's own click as the owner, and a Work brief whose project id names no project starts without one.

This release binds Agentlas OS v1.2.71 at 54a446cf3a9320409a712d0347afde2bb99d43d1; public runtime asset `hephaestus-runtime-v1.2.71.tar.gz` is pinned at SHA-256 `5d9ff2743a32de44d82d2fc97db67aba628fdd84791869c8244278d98179b084`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.110 — 2026-10-30

- Composer: text keeps a usable width in every composer. When a composer is too narrow to give the text its share, the controls step aside into a second row instead of squeezing it (Personal One, the Flow chat row, the split pane and the Work input).
- Hope: a local agent you name by role goes to its teammate session instead of Work, which has no specialist tools without a project.
- Chat: pictures, videos, audio and documents in a conversation show as themselves (a frameless picture, a video that plays in place, an audio player, a document cover from the system thumbnail) instead of a bare link. A file that cannot be shown stays a link to the right panel.
- Supervisor: follow-ups no longer fail with "database is locked" while the background service holds the database; a bug report a person sends carries the typed failure code of the run it is about.

This release binds Agentlas OS v1.2.71 at 54a446cf3a9320409a712d0347afde2bb99d43d1; public runtime asset `hephaestus-runtime-v1.2.71.tar.gz` is pinned at SHA-256 `5d9ff2743a32de44d82d2fc97db67aba628fdd84791869c8244278d98179b084`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.109 — 2026-10-30

- Goals: an episode with nothing to reflect on is no longer recorded as a refused strategy reflection, and the AGI monitor no longer files it as an app defect; a turn hosted by the background service no longer records the closed Desktop admission as a refusal (the ledger only; behaviour is unchanged).
- Tools: `auth.ensure` and `auth.login` read a bare service name such as `{service: "youtube"}` as the owner's saved browser site of that name.

This release binds Agentlas OS v1.2.71 at 54a446cf3a9320409a712d0347afde2bb99d43d1; public runtime asset `hephaestus-runtime-v1.2.71.tar.gz` is pinned at SHA-256 `5d9ff2743a32de44d82d2fc97db67aba628fdd84791869c8244278d98179b084`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.108 — 2026-10-30

- Teams: a full proposal store no longer drops the proposal it has just stored. Once the store was over its cap, every new One team proposal was dropped in the same write that stored it, so team staffing and a Goal's team preparation were refused as "candidate changed". The store now keeps the proposal being added and any proposal holding a reservation, and drops settled proposals first, then started ones, oldest first.
- Goals: a failure in the Goal obligation sweep now leaves one log line naming its cause.

This release binds Agentlas OS v1.2.71 at 54a446cf3a9320409a712d0347afde2bb99d43d1; public runtime asset `hephaestus-runtime-v1.2.71.tar.gz` is pinned at SHA-256 `5d9ff2743a32de44d82d2fc97db67aba628fdd84791869c8244278d98179b084`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.107 — 2026-10-30

- Tools: an app call that writes its arguments next to `operation` instead of under `args` now runs instead of answering "needs id" (the harness `app.call` and One's `one_app_call` read the call the same way; the operation's own schema still judges the fields).
- Teams: a team step that changed nothing outside the app is no longer shown as a failed run (the host no longer invents an "uncertain" outside effect when every observed tool call was local), and the strategy reflection waits for the finished turn like waits and continuations do.
- Sandbox: a full-permission team step that meets the write sandbox (a Blender crash with exit 139, ffmpeg refused a temporary file under /tmp) gets the access its chip covers, including on the content retry; Codex write runs get a product-owned scoped temporary folder.

This release binds Agentlas OS v1.2.71 at 54a446cf3a9320409a712d0347afde2bb99d43d1; public runtime asset `hephaestus-runtime-v1.2.71.tar.gz` is pinned at SHA-256 `5d9ff2743a32de44d82d2fc97db67aba628fdd84791869c8244278d98179b084`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.106 — 2026-10-30

- Failures that came from inside the app: an owner's `/goal` message is no longer failed by its own Goal creation or by a store lock, and a message that a lock refused is started again; a team that answered is no longer shown as a failed run and full permission reaches the team's steps; a tool call whose intent is clear runs instead of being refused (oversized responses, argument-name slips, app operation names, a 5-second browser timeout); `[quiet]` bubbles and raw `NEEDS-INPUT:` lines no longer show in Hope's conversation or in automation reports, and a result that needs input is no longer judged complete; reasoning effort set on an ACP runtime (grok, kimi, cursor, copilot) is recorded as applied.
- Goal: bookkeeping stays readable for team and failed turns; a model change during a Goal takes effect instead of being refused, and a phone's model change reaches the Goal; a team turn that left work continues by itself instead of waiting for "continue".
- Responsiveness: the hourly 5–16 second main-thread stall is gone (a full scan of a 0.5 GB table became a 6 ms read), an automation's Stop handle no longer sticks and fails ten runs in a row, the one-minute database write lock and the repeated 50 MB context-map parse are removed.
- Phone: a message from the phone is settled against the ledger and sent again under the same key instead of staying "unconfirmed", a message left in flight when Desktop restarts is settled or run once, the phone's acknowledgement never waits for the intent judge, and raw codes are not shown on the phone screen.
- Models and runtimes: a pending model choice survives choosing an effort, a superseded or unreadable model choice never blocks sending, Ollama default-tag and custom API (BYOK) endpoints survive a failed read, exact runtime pins refresh without blocking Stop, provider model responses are size-bounded, and a Codex conversation carries on across a model change.
- Browser and tools: browser sessions survive recovery and agent tools, Build and terminal agents share the native browser session and a terminal's browser approvals end with their native grant, and a browser replay is guarded against repeating a step.
- One and Work: follow-ups keep their custody across turn handoffs, undelivered team reports are kept, attachments survive folder, metadata and staging updates, a send saved before a storage read failure is not lost, and a team proposal can be dismissed while the runtime changes.
- Science: a Science conversation's visible rows are committed to and read from its common chat (Science schema 80 and the app store schema 138 are one-way; the Science schema can be restored to 79 with `scripts/science-v80-to-v79.cjs`), the chat's screen pack decides where its approvals and search hits show, and the Science SDK pin moves to the SDK main, and a phone's lost-reply lookup finds a direction sent on the common path.
- Plugins: two common drug-discovery plugins (structural biology and medicinal chemistry) join the built-in set, and a daemon turn attaches the tools of a routed plugin on its first turn.
- Reach: Calendar, Reminders, Notes and Contacts keep their scripting path.
- Goals and tools: Goals, the Goal tree and the AGI monitor keep going on causes inside the app (an internal-cause repeat waits minutes instead of six hours, ended teammate reports no longer block verification, a revised Goal re-divides once instead of leaving a read-only panel); slow app calls answer instead of timing out; tool refusals name the field to fix and near-miss calls read plainly.
- Runs: causes inside the app no longer end a run as failed or show raw host text; a read-only turn whose tool calls were all denied gets one answer-only re-run; a Codex or ACP turn whose stored session cannot reopen starts a fresh session seeded with the history; parked teammate reports reach One promptly.
- Store: Goal ledger and steer queue writes wait for the database lock instead of failing "database is locked", and the v136 and v137 upgrade steps no longer stop on an older store shape.
- Update feed: the feed's target schema matches the store (138).

This release binds Agentlas OS v1.2.71 at 54a446cf3a9320409a712d0347afde2bb99d43d1; public runtime asset `hephaestus-runtime-v1.2.71.tar.gz` is pinned at SHA-256 `5d9ff2743a32de44d82d2fc97db67aba628fdd84791869c8244278d98179b084`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.105 — 2026-10-29

- Owner messages: the owner's message is never refused because of the state of its chat (a Goal that is waiting, a paused or stopped chat), and a direction the turn never took is now sent instead of being dropped. One takes messages through the same intake.
- Phone and Desktop connection: a Desktop that pauses no longer refuses the phone or cuts its own relay channel, a tunnel that arrives late is bound, a phone whose sign-in has expired signs in again by itself and the messages kept for it are delivered, and a revoked session is not kept. A phone state read that fails, hangs or is slow now leaves one log line naming its stage.
- Goal and YouTube rooms: a Goal no longer stops because a team turn's chosen runtime differs from the confirmed one; a Codex conversation record that does not open in time gives way to a fresh session that carries the conversation on in the same turn; on the owner's own turn a teammate check that came back open is advice, not a gate.
- Continuation: every automatic continuation starts the way its source ran, or tells the owner why; one conversation's one-off state no longer leaks into another conversation's memory and a confirmation card that waits for the owner holds its Goal; owner-facing lines say "계속" instead of "이어가기".
- Teams: a chat bound to an installed team keeps its team orchestrator instead of the Work main AI taking its routing.
- Responsiveness: the AGI monitor, which runs every minute, no longer scans a whole big room on the main process (a room that took 5.5 seconds now takes 25 milliseconds), it says that it is alive, retries a wake that a busy store refused, is restarted by Main when its beat stops, and reads a lost runtime session from typed codes; dreaming's duplicate pass groups entries once instead of comparing every pair (10.5 seconds for 20,000 entries became 22 milliseconds).
- Science: a Science tool call is recovered by the common Work journal, classified by its server's own declaration.

This release binds Agentlas OS v1.2.69 at 2b4e27b78d9a1e808142f1e6e510ab7023c7b44d; public runtime asset `hephaestus-runtime-v1.2.69.tar.gz` is pinned at SHA-256 `0bb8ac3eac111fd26bc3a20a7b1657741399b9f87ed8b8f1c87f2402dbd4c283`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.104 — 2026-10-28

- Browser: a browser that a turn inherited, was asked for or got from a default plugin is no longer dropped quietly when the browser host is not ready. The turn is refused before the model is called, with the cause `agentlas-browser-host-unavailable`, and the owner is told once on Desktop and on the phone (sign in, it retries on its own, or send a message to continue). A refused turn no longer erases the browser from the Goal's tool choice, so a Goal turn never runs without the browser it needs.
- Continuation: every automatic continuation now starts the way its source ran, or tells the owner why. After a full-access approval the follow-up chip shows on the phone and in Telegram, and a continuation that used to be refused silently while a Goal waited now runs; sign-in continuation for graph triggers and Telegram replies follow the same rule.
- Science: Science directions, Stop and questions now go through the common steer, cancel and question paths, and the owner's Stop reads "Stopped" instead of a failure.

This release binds Agentlas OS v1.2.69 at 2b4e27b78d9a1e808142f1e6e510ab7023c7b44d; public runtime asset `hephaestus-runtime-v1.2.69.tar.gz` is pinned at SHA-256 `0bb8ac3eac111fd26bc3a20a7b1657741399b9f87ed8b8f1c87f2402dbd4c283`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.103 — 2026-10-28

- Finance: one shared harness now runs Finance, replacing the Finance-only chat loop; research starts in the Finance Work project, Analyst drafts are saved through the common owner confirmation card, company facts gain a revenue fallback, a summary view and a report chart section, and a screen's button (for example Finance "create with AI") opens the plugin workflow its conversation's next turn carries.
- Tools: a tool that a host prompt names is in that turn's tool list; an empty answer before any tool says that nothing ran; a measured local tool judge sees a meaning shortlist and answers in an enforced shape; a judged browser no longer refuses the turn; Ollama, LM Studio, MLX and the hub's own model get one common tool-choice measurement that runs in the background and only between turns.
- Goal: the owner's Stop on the Goal card ends the Goal, judgments carry the model that made them, a quota refusal says why, and a missing tool ends the passes.
- Phone and Telegram: a turn started from the phone or Telegram now continues after its browser sign-in is verified, and a refused continuation is told to the owner with its cause instead of staying silent.
- Failures and cards: twelve typed failure codes are told by their own line, a host card shows without a reload, and the dashboard says "limit reached".
- Safety: the command-line tools that would publish or send outside Agentlas (Artifact publishing, remote triggers, scheduled jobs, messaging, push and similar) are off in every product run; connectors ask or run by the owner's rule; and the environment of the session that launched Agentlas (messaging sockets, tokens, base URLs) is no longer passed on to the runs Agentlas starts.
- Science: Science tools ride the shared tool chain, with one discovery path for Work, One and Science, one host installer serves Main and the daemon, and the Science SDK pin moves to its current main.
- MCP: each call records one effect checkpoint; the Main proxy no longer records a second one for an in-process loop's call.
- Business: the old company-server, NAS and enterprise-license code is removed; team plans are managed on the web, the account menu shows your team seat, and the old Business screens point to the web team console.
- Updates: the updater reads only the official release feed.

This release binds Agentlas OS v1.2.69 at 2b4e27b78d9a1e808142f1e6e510ab7023c7b44d; public runtime asset `hephaestus-runtime-v1.2.69.tar.gz` is pinned at SHA-256 `0bb8ac3eac111fd26bc3a20a7b1657741399b9f87ed8b8f1c87f2402dbd4c283`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.102 — 2026-10-28

- Team seats: the account menu shows your team seat (team name, number of team AI keys, whether Hub sharing is turned off) with a button that opens the team console on the web.
- Business: the old company-server Business screens and the old account-menu entry now point to the team console on the web instead of the retired in-app screens.

This release binds Agentlas OS v1.2.69 at 2b4e27b78d9a1e808142f1e6e510ab7023c7b44d; public runtime asset `hephaestus-runtime-v1.2.69.tar.gz` is pinned at SHA-256 `0bb8ac3eac111fd26bc3a20a7b1657741399b9f87ed8b8f1c87f2402dbd4c283`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.101 — 2026-10-28

- Business teams: a person on an active team seat receives the team's AI keys in the system keychain when signing in or restoring a session and again every ten minutes. Removing the seat, signing out or switching accounts deletes only the keys this feature installed; keys you saved yourself are never overwritten or removed. Offline, the keys stay for at most 24 hours after the last successful check.
- Science: the Science extension now runs on the unified SDK line, which calls the shared host ports Desktop publishes (goal waits, host goal wake, recorded artifact outputs, decisions and the Codex product session store). The release process now refuses to ship unless the Science pin is the SDK's current main.
- Finance: the report rule no longer contradicts saving a query, and an unconnected data source no longer sends the conversation toward a step it cannot take.
- Background reads that hit their time limit can run again with the same input instead of staying blocked.
- Local models: Work turns on a local model (Agentlas Local) now reach the model instead of being refused before anything was sent; the Work journal stays with the desktop app, which also closes any started action whose end never arrived. A daemon that cannot take part is refused with a clear reason before the turn starts.
- Release diagnostics: a failed signing or packaging stage now reports the builder's progress, its first failure and the notarization verdict.

This release binds Agentlas OS v1.2.69 at 2b4e27b78d9a1e808142f1e6e510ab7023c7b44d; public runtime asset `hephaestus-runtime-v1.2.69.tar.gz` is pinned at SHA-256 `0bb8ac3eac111fd26bc3a20a7b1657741399b9f87ed8b8f1c87f2402dbd4c283`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.100 — 2026-10-27

- Work: every Work conversation now has one persistent main AI. Delegated sub-sessions run asynchronously, their results come back to the main AI, and a delegation that cannot finish ends with a typed cause instead of a wedge. The main AI no longer fans a request out into a team by default (the escalation stays available when you ask for a team), and the one-CLI-per-project serialization and the child-session cap are gone — run slots and the seat budget queue the work.
- Goals and long runs: a failed team verification holds the Goal instead of cancelling it, a delegated permission no longer needs a bound execution (Telegram, scheduler, site generation and graph runs keep working), result reports to the main AI retry with bounded backoff and always end with a typed outcome, verifier outages and question cards hold instead of cancelling or completing, and Resume while a turn is live queues for the next sweep. The store schema moves to v135 so a Science loop paused by its agent is recorded as paused.
- Approvals: the personal agent oversees approvals in the rooms it hands work to, approval cards from those rooms show in its conversation and follow the Claude Code / Codex prompt grammar, and "No, and tell the personal agent what to do instead" is available. A stored deny rule under Full access now asks you with an approval chip (once; the rule stays) instead of silently denying, which replaces the deny-first behavior of 1.3.99. Payments still ask under Full access, and the delegation floor also stops Windows deletes and credential paths.
- Personal agent rooms: rooms the personal agent opens for you are read-only, kept out of Work lists and the dashboard, and open from the personal agent; "continue myself" hands one back. Their results and questions no longer push to your phone, while failures still do.
- Finance: results no longer show source, as-of or open-original lines.
- Layout: the split-pane composer no longer overflows when a pane narrows.
- More than 150 further defects found in a two-round review of the Desktop and engine back ends are repaired: paths that could block the AI or you, drop your input or show a failure you should never see, or behave differently per runtime, OS or host.

This release binds Agentlas OS v1.2.69 at 2b4e27b78d9a1e808142f1e6e510ab7023c7b44d; public runtime asset `hephaestus-runtime-v1.2.69.tar.gz` is pinned at SHA-256 `0bb8ac3eac111fd26bc3a20a7b1657741399b9f87ed8b8f1c87f2402dbd4c283`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.99 — 2026-10-27

Includes everything planned for 1.3.92 through 1.3.98, which were not published.

- Release builds: the TypeScript compile step of the app build now gets enough memory on small release machines; its need had grown just past the default limit, which stopped every release candidate since 1.3.92 before it could be built. The private release contracts now prepare the packaged Core tree they read and run in a clean temporary folder of their own, and use a Python interpreter whose reported path equals its real path (a Homebrew Python never does), so a clean release machine no longer fails them on a missing Core receipt, a stray project folder above its temporary directory or an interpreter alias, and a failed private stage reports only gate counts and generic failure codes.
- Goals and automations keep going: a Goal or automation continues from its checkpoint across old recovery diagnostics, an authorized timer wait needs no deadline, a waiting Goal keeps the permission it actually had, repairs, edits and scheduling are no longer blocked by earlier runs, and the team obligations you selected survive a continuation.
- Your messages are kept safe: directions that overflow the queue stay in the durable queue, input waits through a deferred attachment start, queued preparation and follow-ups keep their owner, and an unfinished Goal retry goes through your resume. Accepted follow-ups in Work appear as normal chat messages, and your answer to a question card is honored while the composer toolbar no longer overlaps.
- Approvals: your deny and a payment stop even a Full-access run, local supervisor approvals, browser revocation and sandboxed execution are hardened, full permission is assigned only after the native owner interface is validated, and app control keeps the permission of the current execution across callers.
- Company (Business): employee sessions connect to verified company servers, signed native sessions are retained without browser cookies, company device login no longer assumes single sign-on, and onboarding error notices and the connection popup recover cleanly.
- Runtime and updates: an exact shared-session lease held by a dead process is recovered, update continuity work runs apart from the main process and drains the workers it owns, observation refreshes are bounded during bursts of store events, background supervisor reads are narrower, and deep supervisor catalog results transfer safely.
- Work, Office and Science: Office documents coalesce refreshes and apply each edit once, the Science view retires cleanly when you return to its owner window, the add-view control stays reachable in crowded rails, Work and One composers share the same padding, and personal conversations state the scope of model selection.
- Phone and Telegram: the phone keeps its replay capacity and follows the current owner turn, and long-running Telegram turns stay alive until you stop them. The Finance watchlist floats and the dashboard is wider.
- Agentlas Reach (still off by default, opt-in): no menu is trusted for what it contains, only items recognised by name; a command body granted by an older rule does not outlive that rule; complete raw menu safety evidence is required; steps that are not menus are preserved; and stored dialog grants and sensor usability are revalidated.
- Release checks follow https redirects when hashing the served installer.

This release binds Agentlas OS v1.2.69 at 2b4e27b78d9a1e808142f1e6e510ab7023c7b44d; public runtime asset `hephaestus-runtime-v1.2.69.tar.gz` is pinned at SHA-256 `0bb8ac3eac111fd26bc3a20a7b1657741399b9f87ed8b8f1c87f2402dbd4c283`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.98 — 2026-10-27 (not shipped; folded into 1.3.99)

Includes everything planned for 1.3.92 through 1.3.97, which were not published.

- Release builds: the TypeScript compile step of the app build now gets enough memory on small release machines; its need had grown just past the default limit, which stopped every release candidate since 1.3.92 before it could be built. The private release contracts now prepare the packaged Core tree they read and run in a clean temporary folder of their own, so a clean release machine no longer fails them on a missing Core receipt or a stray project folder above its temporary directory, and a failed private stage reports only gate counts and generic failure codes.
- Goals and automations keep going: a Goal or automation continues from its checkpoint across old recovery diagnostics, an authorized timer wait needs no deadline, a waiting Goal keeps the permission it actually had, repairs, edits and scheduling are no longer blocked by earlier runs, and the team obligations you selected survive a continuation.
- Your messages are kept safe: directions that overflow the queue stay in the durable queue, input waits through a deferred attachment start, queued preparation and follow-ups keep their owner, and an unfinished Goal retry goes through your resume. Accepted follow-ups in Work appear as normal chat messages, and your answer to a question card is honored while the composer toolbar no longer overlaps.
- Approvals: your deny and a payment stop even a Full-access run, local supervisor approvals, browser revocation and sandboxed execution are hardened, full permission is assigned only after the native owner interface is validated, and app control keeps the permission of the current execution across callers.
- Company (Business): employee sessions connect to verified company servers, signed native sessions are retained without browser cookies, company device login no longer assumes single sign-on, and onboarding error notices and the connection popup recover cleanly.
- Runtime and updates: an exact shared-session lease held by a dead process is recovered, update continuity work runs apart from the main process and drains the workers it owns, observation refreshes are bounded during bursts of store events, background supervisor reads are narrower, and deep supervisor catalog results transfer safely.
- Work, Office and Science: Office documents coalesce refreshes and apply each edit once, the Science view retires cleanly when you return to its owner window, the add-view control stays reachable in crowded rails, Work and One composers share the same padding, and personal conversations state the scope of model selection.
- Phone and Telegram: the phone keeps its replay capacity and follows the current owner turn, and long-running Telegram turns stay alive until you stop them. The Finance watchlist floats and the dashboard is wider.
- Agentlas Reach (still off by default, opt-in): no menu is trusted for what it contains, only items recognised by name; a command body granted by an older rule does not outlive that rule; complete raw menu safety evidence is required; steps that are not menus are preserved; and stored dialog grants and sensor usability are revalidated.
- Release checks follow https redirects when hashing the served installer.

This release binds Agentlas OS v1.2.69 at 2b4e27b78d9a1e808142f1e6e510ab7023c7b44d; public runtime asset `hephaestus-runtime-v1.2.69.tar.gz` is pinned at SHA-256 `0bb8ac3eac111fd26bc3a20a7b1657741399b9f87ed8b8f1c87f2402dbd4c283`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.97 — 2026-10-27 (not shipped; folded into 1.3.98)

Includes everything planned for 1.3.92 through 1.3.96, which were not published.

- Release builds: the TypeScript compile step of the app build now gets enough memory on small release machines; its need had grown just past the default limit, which stopped every release candidate since 1.3.92 before it could be built. The private release contracts now run in a clean temporary folder of their own, so a stray project folder above the machine's temporary directory cannot make them fail, and a failed private stage reports only gate counts and generic failure codes.
- Goals and automations keep going: a Goal or automation continues from its checkpoint across old recovery diagnostics, an authorized timer wait needs no deadline, a waiting Goal keeps the permission it actually had, repairs, edits and scheduling are no longer blocked by earlier runs, and the team obligations you selected survive a continuation.
- Your messages are kept safe: directions that overflow the queue stay in the durable queue, input waits through a deferred attachment start, queued preparation and follow-ups keep their owner, and an unfinished Goal retry goes through your resume. Accepted follow-ups in Work appear as normal chat messages, and your answer to a question card is honored while the composer toolbar no longer overlaps.
- Approvals: your deny and a payment stop even a Full-access run, local supervisor approvals, browser revocation and sandboxed execution are hardened, full permission is assigned only after the native owner interface is validated, and app control keeps the permission of the current execution across callers.
- Company (Business): employee sessions connect to verified company servers, signed native sessions are retained without browser cookies, company device login no longer assumes single sign-on, and onboarding error notices and the connection popup recover cleanly.
- Runtime and updates: an exact shared-session lease held by a dead process is recovered, update continuity work runs apart from the main process and drains the workers it owns, observation refreshes are bounded during bursts of store events, background supervisor reads are narrower, and deep supervisor catalog results transfer safely.
- Work, Office and Science: Office documents coalesce refreshes and apply each edit once, the Science view retires cleanly when you return to its owner window, the add-view control stays reachable in crowded rails, Work and One composers share the same padding, and personal conversations state the scope of model selection.
- Phone and Telegram: the phone keeps its replay capacity and follows the current owner turn, and long-running Telegram turns stay alive until you stop them. The Finance watchlist floats and the dashboard is wider.
- Agentlas Reach (still off by default, opt-in): no menu is trusted for what it contains, only items recognised by name; a command body granted by an older rule does not outlive that rule; complete raw menu safety evidence is required; steps that are not menus are preserved; and stored dialog grants and sensor usability are revalidated.
- Release checks follow https redirects when hashing the served installer.

This release binds Agentlas OS v1.2.69 at 2b4e27b78d9a1e808142f1e6e510ab7023c7b44d; public runtime asset `hephaestus-runtime-v1.2.69.tar.gz` is pinned at SHA-256 `0bb8ac3eac111fd26bc3a20a7b1657741399b9f87ed8b8f1c87f2402dbd4c283`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.96 — 2026-10-27 (not shipped; folded into 1.3.97)

Includes everything planned for 1.3.92 through 1.3.95, which were not published.

- Release builds: the TypeScript compile step of the app build now gets enough memory on small release machines; its need had grown just past the default limit, which stopped every release candidate since 1.3.92 before it could be built. A failed private release stage now also reports the engine's fatal line.
- Goals and automations keep going: a Goal or automation continues from its checkpoint across old recovery diagnostics, an authorized timer wait needs no deadline, a waiting Goal keeps the permission it actually had, repairs, edits and scheduling are no longer blocked by earlier runs, and the team obligations you selected survive a continuation.
- Your messages are kept safe: directions that overflow the queue stay in the durable queue, input waits through a deferred attachment start, queued preparation and follow-ups keep their owner, and an unfinished Goal retry goes through your resume. Accepted follow-ups in Work appear as normal chat messages, and your answer to a question card is honored while the composer toolbar no longer overlaps.
- Approvals: your deny and a payment stop even a Full-access run, local supervisor approvals, browser revocation and sandboxed execution are hardened, full permission is assigned only after the native owner interface is validated, and app control keeps the permission of the current execution across callers.
- Company (Business): employee sessions connect to verified company servers, signed native sessions are retained without browser cookies, company device login no longer assumes single sign-on, and onboarding error notices and the connection popup recover cleanly.
- Runtime and updates: an exact shared-session lease held by a dead process is recovered, update continuity work runs apart from the main process and drains the workers it owns, observation refreshes are bounded during bursts of store events, background supervisor reads are narrower, and deep supervisor catalog results transfer safely.
- Work, Office and Science: Office documents coalesce refreshes and apply each edit once, the Science view retires cleanly when you return to its owner window, the add-view control stays reachable in crowded rails, Work and One composers share the same padding, and personal conversations state the scope of model selection.
- Phone and Telegram: the phone keeps its replay capacity and follows the current owner turn, and long-running Telegram turns stay alive until you stop them. The Finance watchlist floats and the dashboard is wider.
- Agentlas Reach (still off by default, opt-in): no menu is trusted for what it contains, only items recognised by name; a command body granted by an older rule does not outlive that rule; complete raw menu safety evidence is required; steps that are not menus are preserved; and stored dialog grants and sensor usability are revalidated.
- Release checks follow https redirects when hashing the served installer.

This release binds Agentlas OS v1.2.69 at 2b4e27b78d9a1e808142f1e6e510ab7023c7b44d; public runtime asset `hephaestus-runtime-v1.2.69.tar.gz` is pinned at SHA-256 `0bb8ac3eac111fd26bc3a20a7b1657741399b9f87ed8b8f1c87f2402dbd4c283`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.95 — 2026-10-27 (not shipped; folded into 1.3.96)

Includes everything planned for 1.3.92 through 1.3.94, which were not published.

- Goals and automations keep going: a Goal or automation continues from its checkpoint across old recovery diagnostics, an authorized timer wait needs no deadline, a waiting Goal keeps the permission it actually had, repairs, edits and scheduling are no longer blocked by earlier runs, and the team obligations you selected survive a continuation.
- Your messages are kept safe: directions that overflow the queue stay in the durable queue, input waits through a deferred attachment start, queued preparation and follow-ups keep their owner, and an unfinished Goal retry goes through your resume. Accepted follow-ups in Work appear as normal chat messages, and your answer to a question card is honored while the composer toolbar no longer overlaps.
- Approvals: your deny and a payment stop even a Full-access run, local supervisor approvals, browser revocation and sandboxed execution are hardened, full permission is assigned only after the native owner interface is validated, and app control keeps the permission of the current execution across callers.
- Company (Business): employee sessions connect to verified company servers, signed native sessions are retained without browser cookies, company device login no longer assumes single sign-on, and onboarding error notices and the connection popup recover cleanly.
- Runtime and updates: an exact shared-session lease held by a dead process is recovered, update continuity work runs apart from the main process and drains the workers it owns, observation refreshes are bounded during bursts of store events, background supervisor reads are narrower, and deep supervisor catalog results transfer safely.
- Work, Office and Science: Office documents coalesce refreshes and apply each edit once, the Science view retires cleanly when you return to its owner window, the add-view control stays reachable in crowded rails, Work and One composers share the same padding, and personal conversations state the scope of model selection.
- Phone and Telegram: the phone keeps its replay capacity and follows the current owner turn, and long-running Telegram turns stay alive until you stop them. The Finance watchlist floats and the dashboard is wider.
- Agentlas Reach (still off by default, opt-in): no menu is trusted for what it contains, only items recognised by name; a command body granted by an older rule does not outlive that rule; complete raw menu safety evidence is required; steps that are not menus are preserved; and stored dialog grants and sensor usability are revalidated.
- Release checks follow https redirects when hashing the served installer.

This release binds Agentlas OS v1.2.69 at 2b4e27b78d9a1e808142f1e6e510ab7023c7b44d; public runtime asset `hephaestus-runtime-v1.2.69.tar.gz` is pinned at SHA-256 `0bb8ac3eac111fd26bc3a20a7b1657741399b9f87ed8b8f1c87f2402dbd4c283`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.94 — 2026-10-27 (not shipped; folded into 1.3.95)

Includes everything planned for 1.3.92 and 1.3.93, which were not published.

- Goals and automations keep going: a Goal or automation continues from its checkpoint across old recovery diagnostics, an authorized timer wait needs no deadline, a waiting Goal keeps the permission it actually had, repairs, edits and scheduling are no longer blocked by earlier runs, and the team obligations you selected survive a continuation.
- Your messages are kept safe: directions that overflow the queue stay in the durable queue, input waits through a deferred attachment start, queued preparation and follow-ups keep their owner, and an unfinished Goal retry goes through your resume. Accepted follow-ups in Work appear as normal chat messages, and your answer to a question card is honored while the composer toolbar no longer overlaps.
- Approvals: your deny and a payment stop even a Full-access run, local supervisor approvals, browser revocation and sandboxed execution are hardened, full permission is assigned only after the native owner interface is validated, and app control keeps the permission of the current execution across callers.
- Company (Business): employee sessions connect to verified company servers, signed native sessions are retained without browser cookies, company device login no longer assumes single sign-on, and onboarding error notices and the connection popup recover cleanly.
- Runtime and updates: an exact shared-session lease held by a dead process is recovered, update continuity work runs apart from the main process and drains the workers it owns, observation refreshes are bounded during bursts of store events, background supervisor reads are narrower, and deep supervisor catalog results transfer safely.
- Work, Office and Science: Office documents coalesce refreshes and apply each edit once, the Science view retires cleanly when you return to its owner window, the add-view control stays reachable in crowded rails, Work and One composers share the same padding, and personal conversations state the scope of model selection.
- Phone and Telegram: the phone keeps its replay capacity and follows the current owner turn, and long-running Telegram turns stay alive until you stop them. The Finance watchlist floats and the dashboard is wider.
- Agentlas Reach (still off by default, opt-in): no menu is trusted for what it contains, only items recognised by name; a command body granted by an older rule does not outlive that rule; complete raw menu safety evidence is required; steps that are not menus are preserved; and stored dialog grants and sensor usability are revalidated.
- Release checks follow https redirects when hashing the served installer.

This release binds Agentlas OS v1.2.69 at 2b4e27b78d9a1e808142f1e6e510ab7023c7b44d; public runtime asset `hephaestus-runtime-v1.2.69.tar.gz` is pinned at SHA-256 `0bb8ac3eac111fd26bc3a20a7b1657741399b9f87ed8b8f1c87f2402dbd4c283`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.93 — 2026-10-27 (not shipped; folded into 1.3.94)

Includes everything planned for 1.3.92, which was not published.

- Goals and automations keep going: a Goal or automation continues from its checkpoint across old recovery diagnostics, an authorized timer wait needs no deadline, a waiting Goal keeps the permission it actually had, repairs, edits and scheduling are no longer blocked by earlier runs, and the team obligations you selected survive a continuation.
- Your messages are kept safe: directions that overflow the queue stay in the durable queue, input waits through a deferred attachment start, queued preparation and follow-ups keep their owner, and an unfinished Goal retry goes through your resume. Accepted follow-ups in Work appear as normal chat messages, and your answer to a question card is honored while the composer toolbar no longer overlaps.
- Approvals: your deny and a payment stop even a Full-access run, local supervisor approvals, browser revocation and sandboxed execution are hardened, full permission is assigned only after the native owner interface is validated, and app control keeps the permission of the current execution across callers.
- Company (Business): employee sessions connect to verified company servers, signed native sessions are retained without browser cookies, company device login no longer assumes single sign-on, and onboarding error notices and the connection popup recover cleanly.
- Runtime and updates: an exact shared-session lease held by a dead process is recovered, update continuity work runs apart from the main process and drains the workers it owns, observation refreshes are bounded during bursts of store events, background supervisor reads are narrower, and deep supervisor catalog results transfer safely.
- Work, Office and Science: Office documents coalesce refreshes and apply each edit once, the Science view retires cleanly when you return to its owner window, the add-view control stays reachable in crowded rails, Work and One composers share the same padding, and personal conversations state the scope of model selection.
- Phone and Telegram: the phone keeps its replay capacity and follows the current owner turn, and long-running Telegram turns stay alive until you stop them. The Finance watchlist floats and the dashboard is wider.
- Agentlas Reach (still off by default, opt-in): no menu is trusted for what it contains, only items recognised by name; a command body granted by an older rule does not outlive that rule; complete raw menu safety evidence is required; steps that are not menus are preserved; and stored dialog grants and sensor usability are revalidated.
- Release checks follow https redirects when hashing the served installer.

This release binds Agentlas OS v1.2.69 at 2b4e27b78d9a1e808142f1e6e510ab7023c7b44d; public runtime asset `hephaestus-runtime-v1.2.69.tar.gz` is pinned at SHA-256 `0bb8ac3eac111fd26bc3a20a7b1657741399b9f87ed8b8f1c87f2402dbd4c283`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.92 — 2026-10-27 (not shipped; folded into 1.3.93)

Committed desktop reliability updates: retain company native sessions when browser cookies are unavailable; improve onboarding error notices and connection-window recovery; show Work followups as messages. Respect saved denials and require confirmation for payments, even in Full access. Graph retries recheck execution and external-effect evidence before replay. Science tools classify generated-file tracking consistently using the shared tool-effect predicate.

This release binds Agentlas OS v1.2.69 at 2b4e27b78d9a1e808142f1e6e510ab7023c7b44d; public runtime asset `hephaestus-runtime-v1.2.69.tar.gz` is pinned at SHA-256 `0bb8ac3eac111fd26bc3a20a7b1657741399b9f87ed8b8f1c87f2402dbd4c283`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.91 — 2026-10-25

Includes everything planned for 1.3.90, which was not published.

- An owner message always gets through: when the app is restarting, a session or Work project is busy, or a run is still stopping, the message waits with its reason on screen and is delivered later instead of being refused. A Goal without a recorded grant resumes from your message, a paused Goal can be resumed from the phone, and the Goal bar always keeps working buttons and says what is true now.
- Answers on Work question cards always reach the agent, also while a Goal keeps the room busy; an answer to a question that was replaced goes out as a new message naming it, and a tap on a One question card while a run is going answers at once.
- The right-hand panel no longer stalls. Document tabs have a close button, and a newer version of a document closes the run's older tabs automatically.
- Telegram: a message waiting for its room survives a quit, update or crash, a message refused "not ready yet" starts again, and a failed ending that still asks you a question is sent as that question.
- Windows: Stop ends the whole process tree of a run, so an agent no longer keeps editing files after you press it. Command-line agents installed through npm start directly with their arguments intact, and tool-gate hooks run under PowerShell.
- Windows: Claude Code write runs start again. Edits are allowed and every shell command goes through the Agentlas tool gate (Windows has no Claude Code sandbox), and the run notice says so.
- Windows: runtimes stay isolated in their own product folders without Developer Mode (folder junctions, hard links, or a copy readable only by your account), command-line agents read your Windows profile folder, and large saved keys are stored in pieces. One slow key read no longer locks every other key, and Retry in Settings retries the keys that failed.
- Windows networking: the app, the background service and managed installs follow your proxy settings (including PAC) and trust the certificates in the Windows certificate store, while local model servers are always reached directly. `OLLAMA_HOST`, `LMSTUDIO_HOST` and `MLX_HOST` are read the way Ollama reads them.
- Windows phone link: the phone terminal speaks `cmd.exe`, the bridge moves to a free port when Windows reserves the remembered one, the right network adapter is chosen on localized Windows, and Korean engine output is no longer garbled.
- Windows: the tray icon is shipped, notifications show and open the chat they came from, signing out of or shutting down Windows closes the app without a prompt, start-at-login uses the standard Run entry (Korean user names work, nothing flashes, and a setting turned off in Task Manager stays off), and Ctrl+W no longer closes the window. The One window has no menu bar, Settings and About are in the menus, and Windows paths, key names and words appear in the interface.
- Windows: Work runs with Full access no longer fail to build their tools, and the command tool runs Windows PowerShell (Stop and time limits end the whole tree). Folder swaps retry when antivirus holds a file, and file names are safe for Windows.
- Question cards have a new design in One, Work and agent questions: options with radio buttons or check boxes, an "Other" field, and Skip and Submit (Cmd/Ctrl+Enter). A multi-select question in One is a question card again instead of an approval card with a disabled Approve.
- The first One message after signing in works without restarting the app when the background service started while you were signed out.
- Final answers no longer show internal tool-call or work-reference JSON.
- Updates: Check for Updates offers Restart and Install on every screen, the install log states what protected the update on each platform, a company update mirror on Windows and Linux needs a signed release list, and differential downloads use single-range requests so they no longer fall back to the full installer.
- Goals: a Goal that keeps failing for the same reason waits longer each time (5 minutes, then 30, then 6 hours) instead of starting a paid run every minute, and a run that ends while the window is minimized still shows its completion alert.
- Agentlas Reach (still off by default, opt-in): plain menu commands are usable without opening them first, only menu commands recognised as harmless are used, apps on Linux and Windows are matched to their running programs, new windows are judged before they are closed, and more sensitive apps are excluded.

This release binds Agentlas OS v1.2.69 at 2b4e27b78d9a1e808142f1e6e510ab7023c7b44d; public runtime asset `hephaestus-runtime-v1.2.69.tar.gz` is pinned at SHA-256 `0bb8ac3eac111fd26bc3a20a7b1657741399b9f87ed8b8f1c87f2402dbd4c283`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.90 — 2026-10-25 (not shipped; folded into 1.3.91)

- Windows: Stop ends the whole process tree of a run, so an agent no longer keeps editing files after you press it. Command-line agents installed through npm start directly with their arguments intact, and tool-gate hooks run under PowerShell.
- Windows: Claude Code write runs start again. Edits are allowed and every shell command goes through the Agentlas tool gate (Windows has no Claude Code sandbox), and the run notice says so.
- Windows: runtimes stay isolated in their own product folders without Developer Mode (folder junctions, hard links, or a copy readable only by your account), command-line agents read your Windows profile folder, and large saved keys are stored in pieces. One slow key read no longer locks every other key, and Retry in Settings retries the keys that failed.
- Windows networking: the app, the background service and managed installs follow your proxy settings (including PAC) and trust the certificates in the Windows certificate store, while local model servers are always reached directly. `OLLAMA_HOST`, `LMSTUDIO_HOST` and `MLX_HOST` are read the way Ollama reads them.
- Windows phone link: the phone terminal speaks `cmd.exe`, the bridge moves to a free port when Windows reserves the remembered one, the right network adapter is chosen on localized Windows, and Korean engine output is no longer garbled.
- Windows: the tray icon is shipped, notifications show and open the chat they came from, signing out of or shutting down Windows closes the app without a prompt, start-at-login uses the standard Run entry (Korean user names work, nothing flashes, and a setting turned off in Task Manager stays off), and Ctrl+W no longer closes the window. The One window has no menu bar, Settings and About are in the menus, and Windows paths, key names and words appear in the interface.
- Windows: Work runs with Full access no longer fail to build their tools, and the command tool runs Windows PowerShell (Stop and time limits end the whole tree). Folder swaps retry when antivirus holds a file, and file names are safe for Windows.
- Question cards have a new design in One, Work and agent questions: options with radio buttons or check boxes, an "Other" field, and Skip and Submit (Cmd/Ctrl+Enter). A multi-select question in One is a question card again instead of an approval card with a disabled Approve.
- An owner message always gets through to a Goal, even when the Goal is paused or stuck, from the app, the phone or Telegram; the Goal chip tells you what to do when it cannot resume on its own.
- Opening the right-hand panel of a One room and focusing the window no longer stall the app.
- The first One message after signing in works without restarting the app when the background service started while you were signed out.
- Final answers no longer show internal tool-call or work-reference JSON.
- Updates: Check for Updates offers Restart and Install on every screen, the install log states what protected the update on each platform, a company update mirror on Windows and Linux needs a signed release list, and differential downloads use single-range requests so they no longer fall back to the full installer.
- Goals: a Goal that keeps failing for the same reason waits longer each time (5 minutes, then 30, then 6 hours) instead of starting a paid run every minute, and a run that ends while the window is minimized still shows its completion alert.
- Agentlas Reach (still off by default, opt-in): plain menu commands are usable without opening them first, only menu commands recognised as harmless are used, apps on Linux and Windows are matched to their running programs, new windows are judged before they are closed, and more sensitive apps are excluded.

This release binds Agentlas OS v1.2.69 at 2b4e27b78d9a1e808142f1e6e510ab7023c7b44d; public runtime asset `hephaestus-runtime-v1.2.69.tar.gz` is pinned at SHA-256 `0bb8ac3eac111fd26bc3a20a7b1657741399b9f87ed8b8f1c87f2402dbd4c283`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.89 — 2026-10-24

- Windows: closing the last window with X or choosing Exit (Ctrl+Q on Linux) quits the app instead of leaving it running without a window, quitting takes a second or two instead of about 30, launching the app again reopens it (also when the launch arrives while it is quitting), and the app no longer opens blank console windows while it works.
- Windows uninstaller: removing the app keeps your data by default; two clearly labelled options remove app data as well. Updates and silent uninstalls never delete data, and a protocol registration that belongs to another installation is left alone.
- Small windows (1024×768): the Work room keeps a way back to the sidebar, View > Toggle Sidebar works in Work, and View > Back (Alt+Left) returns to the previous screen. The Work composer toolbar stays on one line and folds its chips to icons when space runs out.
- Sign-in states: a runtime that is signed out (for example Grok or another ACP agent) shows "sign in required" with a Connect button instead of a generic error, and model listing, detection and turns never start a sign-in on their own. A saved Agentlas engine sign-in is shown as signed in after an update instead of as signed out.
- Cursor and GitHub Copilot setup shows the official install command for your operating system, and Cursor installed with its Windows installer is found without restarting Agentlas.
- Local models: first-run setup counts a running Ollama, every Ollama request asks for a context window that fits the prompt and tells the server not to cut it, and LM Studio's on-demand window is read back. A prompt that is too large for the model stops with a clear message instead of being silently truncated.
- An answer that names a file you asked for is checked before it stands: if that file does not exist, the answer says so and a warning is shown.
- Presentations: `document.deck.build` designs a new PowerPoint deck in code, then renders and lints it, and `document.render` draws a deck as the file actually looks (shapes, table colours, native charts, pictures). The installed app ships everything the deck builder needs.
- Company server: Settings shows whether this Desktop is connected to a company Agentlas Enterprise Server and lets you enroll with the one-time code from your admin, re-check, or disconnect. Managed configuration, seat tokens and the company update feed are supported, and company-server requests trust the operating system's certificate store. A personal install does not see this card.
- Organization screens are shown only to organization accounts or after opening a company link. An approved employee connection resumes after a restart or a new sign-in, and a device signed in with the same personal account is registered automatically.
- Workforce and automations: every configured runtime can lead a Workforce run under the permission you configured for it, and read-only automations run on every runtime through that runtime's own read mode instead of stopping before the first stage.
- A tool call that times out or is aborted is closed in the Work journal with how it ended and no longer blocks the rest of its step; only an identical repeat of that call waits.
- Agentlas Reach (opt-in): a new Settings switch, "Explore this desktop's apps", is off by default and asks for your agreement before it turns on. When on, agents can use the apps installed on this computer through Reach on macOS, Windows and Linux, and only anonymous descriptions of what an app can do are shared; nothing about you or your content.
- Science runs share Work's sessions, approvals, question cards and Goal waits, so a Science question, wait or saved output continues the same way after a restart.
- A failed ontology check says why (which sources are stale and for what reason, write access, schema), and the dashboard's "sign in required" line sits inside its card.

This release binds Agentlas OS v1.2.68 at bc8826ffbe6ed35503cb73fcd992325aa4fda1aa; public runtime asset `hephaestus-runtime-v1.2.68.tar.gz` is pinned at SHA-256 `78bb93d01544a78e8c34223b6fd40710468a1f16d136e39e2dbaaaf1a1bd4937`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.88 — 2026-10-23

- Keep total input usage unknown when Claude does not report every cache component, while preserving independently reported output usage.

This release binds Agentlas OS v1.2.67 at 704ce1ead2a5bac712cf835b290bde12053a5db1; public runtime asset `hephaestus-runtime-v1.2.67.tar.gz` is pinned at SHA-256 `c5ae6a2c8502c1eaee09f079e860e7f17886b9ef7d1880577c1655e6553a94a1`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.87 — 2026-10-22

- Work delegated by One remains visible without a project, and open Work lists refresh as tasks change. Reviewed results can be accepted explicitly against the latest task and run.
- The personal One message box grows with longer drafts. Fast replies can use Agentlas after an explicit server-processing notice, with the feature off by default; delegated Work keeps its own execution environment.
- One's split pane shares the current-run and earlier-output reader, so saved outputs remain available beyond the recent event window.
- App navigation refuses screens that do not exist, and Work screens retain native menu and app-control navigation.
- Finance query cards identify the query and provide a visible source link; SEC filings also show earlier issuer names when available.
- Tool-name recovery points to callable tools, code-mode failures remain compact, and concurrent calls from one run no longer block each other as if their outcomes were lost.
- Agentlas Light conversations rotate and admit against a 100K window, so a long conversation is folded before it reaches the model's long-context limit; Normal and Hard keep their 128K window.
- Antigravity quota and sign-in failures are read from its typed error line instead of being taken for a refusal, and a safety block is told apart from a malformed call by Antigravity's own stop reason.
- A question whose close marker was misspelled or left out is shown as the question instead of an empty reply.
- A run that ended on an empty model answer, the Agentlas service being unavailable, or a context-limit refusal now says that first instead of a generic line.
- When a team room's background run ends with work left, its Goal waits for you instead of being cancelled; saying continue picks it up.
- The Desktop-to-daemon channel records why it closed (one reason line on each side), so a lost phone link can be traced.
- A bounded repeating request such as "once an hour, ten in all" is read as typed numbers and runs on the host's schedule: the host computes the end, and the first service turn no longer ends the Goal; each round resumes as an ordinary Desktop Goal turn.
- A bounded repeating request no longer loses a round to a failure: when the first run fails, hits a quota or a sign-in problem, or is interrupted by closing the app, the next slot is booked instead of the Goal being cancelled, and a first run that ends on a question waits for your answer.

This release binds Agentlas OS v1.2.67 at 704ce1ead2a5bac712cf835b290bde12053a5db1; public runtime asset `hephaestus-runtime-v1.2.67.tar.gz` is pinned at SHA-256 `c5ae6a2c8502c1eaee09f079e860e7f17886b9ef7d1880577c1655e6553a94a1`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.86 — 2026-10-21

- The native channel re-attach no longer stops for good while a downloaded update merely waits to be installed, so the supervisor conversation and the phone link come back after a channel loss instead of staying gone until the app restarts.
- A Goal that has finished its plan is now verified instead of idling into a decision card: the first idle pass after the plan is done ends the passes, the host verifier can bind a Goal parked on its own follow-up, and the owner is asked only when the verifier asks for a retry. A host-claimed verification can now close a finished Goal, and each such turn end runs one verification call.
- A background strategy reflection no longer breaks a waiting Goal: it runs outside the sealed run's effect ledger, so the wait is not cancelled and the Goal resumes from its checkpoint instead of restarting with a new context.
- A usage limit on Grok or another open ACP agent is told apart from an unsettled turn: a refusal before the prompt is sent keeps its not-dispatched mark so the waiting message is re-queued and the next runtime is tried, a refusal after the prompt counts only when nothing ran, a limit that belongs to the request or the machine (context window, tokens, tools, seats) is not read as a spent allowance, a rate limit is told apart from an exhausted allowance, open ACP seats keep separate limit and sign-in verdicts, a plan no longer replays a paid turn, and the fallback notice says the usage limit was reached.
- A saved Finance report shows where its values came from and how old they are: a sources block lists providers and as-of dates, skips scaffold sections and URL-and-time listings, the limits line reads a provider note's first line on every surface, the phone lists a fact's values one per line, and right-to-left reports keep each value's own direction.
- The Finance portfolio panel and the watchlist say whose price each value is and from when: a price you entered is labelled as entered, not shown as a market quote.
- SEC company facts carry the dividend concepts, read as a series.
- A question card is sized by the chat column it sits in: in a short window the conversation and a review card's Save stay reachable, the card starts folded when it cannot fit, and its secondary text is darker (4.5:1 or better in both themes).
- A real question in an ask fence that has no options is now shown as plain text instead of leaving an empty reply.
- A run that ends without a reply now says why and what to do next, in the app language, and a provider's own outcome (a refusal, a limit or a sign-in problem) is no longer labelled an app problem.
- When the Agentlas model service refuses a request before it reaches a model (out of credits, rate limited, signed out), the refusal is now read as a turn that was never delivered: the app says why, retries a rate-limited request after its Retry-After, shows the sign-in button, and can hand the request to the next model in the pool, instead of reporting that the request may already have run.

This release binds Agentlas OS v1.2.67 at 704ce1ead2a5bac712cf835b290bde12053a5db1; public runtime asset `hephaestus-runtime-v1.2.67.tar.gz` is pinned at SHA-256 `c5ae6a2c8502c1eaee09f079e860e7f17886b9ef7d1880577c1655e6553a94a1`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.85 — 2026-10-20

- Toolchains: every callable Toolchain is now its own tool for agents and for the teammates who do their work, a graph made only of fixed code or tool steps is refused as a graph and pointed at a Toolchain, the older crystallization of graphs into Toolchains is retired (the two callable-graph contracts that existed no longer reach agents), and the Toolchain screen and the instructions models read now say plainly which is which.
- A borrowed agent's team stages continue one session on every runtime that can resume (Codex now resumes under each stage's tool handles; Grok, Cursor and open ACP agents such as GitHub Copilot share it too), your memory forget ends the shared session, a failed or refused stage no longer drops the wrong session, a stage that used most of the model's window starts fresh, and /clear or deleting a chat closes the chat's idle background processes, from the phone as well. A teammate started as a new session is isolated again instead of joining the member's shared session.
- A Goal the app drove to an idle stop now ends on a decision card (continue on its own judgment, stop here and summarize, or type an answer) and is held until you answer, with a notification; the AGI's questions to you (payment, sign-in, security check, goal change, app restart) are cards that ring too, and a tool's direct question rings when the window is not in front.
- The question card has a height ceiling, folds to a title row (it keeps waiting for your answer), reads in the dark theme and no longer hides a review card's Save button; an answer with many result cards shows the newest eight and folds the older settled cards behind a button, and cards that wait for you, run or failed are never folded.
- Finance: a portfolio valuation prices every held asset (up to 100) instead of the first five, an exchange label such as NMS or KRX now matches the provider's market and an unpriced holding says why, the Artifacts gallery gives each currency's donut its own chart card, a Korean ticker in a donut label is drawn whole, and a Finance query that reached no provider data is reported as unavailable with a next step instead of "ok".
- Finance reports and holdings: tables written in a saved report and saved-query charts now show in the report view, saved price and Treasury series are drawn on the phone too, the review card, the Add holdings dialog and the portfolio panel share one rows editor that lists what to fix, a model can no longer mark, cancel or reopen your review card, and an oversize proposal keeps its place in the phone's history. Finance popups, result cards and sheets, including the Analyst manager, share one card language in light and dark.
- A Codex profile row that names no model no longer fails every optional judgment (photo extraction, tool-need and small classification judgments) before it starts, and a Grok or ACP agent that refuses a prompt for a usage limit before doing any work is treated as a quota failure, so the app cools that runtime down instead of calling it again on every turn.

This release binds Agentlas OS v1.2.67 at 704ce1ead2a5bac712cf835b290bde12053a5db1; public runtime asset `hephaestus-runtime-v1.2.67.tar.gz` is pinned at SHA-256 `c5ae6a2c8502c1eaee09f079e860e7f17886b9ef7d1880577c1655e6553a94a1`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.84 — 2026-10-20

- A Goal that asked you a question is held until you answer instead of being woken again and again, and a Goal's next turn is now woken by the app itself: no hidden "Goal continuation" automation is written any more, and the old ones are switched off once and kept as history.
- AGI: the native-harness bypass is limited to tools that are actually broken, a teammate the AGI starts runs with write permission at most, an owner question counts as asked only after it reached your room, and a retired Goal-continuation row no longer counts as a continuation.
- Automatic cookie refresh no longer replaces one account's sign-in with another's: on Windows it decides per login group from the fixed sign-in cookies, keeps another account's complete sign-in on every path, ignores expired rows, and unwraps the browser key without blocking the app.
- A borrowed agent's own team turns continue one session instead of starting cold at every stage; parallel packets of one agent no longer share a session, and a failed or stopped stage forgets its session on every runtime.
- A learning becomes a change candidate only after it comes back from separate runs, a proposed change shows what it does to each file, and an idle background proposer prepares at most one proposal per agent per day; applying a change still needs your approval of the diff. The unused agent growth-proposal cards are removed.
- A Toolchain is now an MCP-shaped tool for an app or page, found from how agents used tools; once promoted its health is watched, one whose real calls keep failing is pulled back and repaired, graph copies saved for a single occasion are refused, and Windows program and script paths are recognized as the same program as their POSIX spelling.
- Finance: results, saved notes and data views now render inside the conversation, a Finance chat runs on the ordinary Work project and chat, dashboard feeds are bounded, and the phone shows the retained result cards in its history.
- Finance chat: ordinary requests reach the finance operations, the Finance plugin accepts the metadata Claude Code attaches to every tool call (planning, compute and valuation no longer fail with invalid parameters), holdings read from a photo or pasted text appear as an editable card and only your Save stores them, and a Work conversation's plan stays a Finance report. If you had the Finance plugin enabled, prepare its tools once more after updating.
- The bundled Agentlas OS runtime is v1.2.67: Hub search results carry their own descriptions, and the code map includes the verification files that CI workflows and test commands name.

This release binds Agentlas OS v1.2.67 at 704ce1ead2a5bac712cf835b290bde12053a5db1; public runtime asset `hephaestus-runtime-v1.2.67.tar.gz` is pinned at SHA-256 `c5ae6a2c8502c1eaee09f079e860e7f17886b9ef7d1880577c1655e6553a94a1`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.83 — 2026-10-20

- Strategy approvals: a proposal that cannot be applied no longer opens an approval pop-up, a Goal contract change waits in the strategy panel instead of interrupting you, the approval sheet sits with the composer, proposals that need your decision are marked as such, and a model's own call can no longer approve a strategy for you. Command automations no longer produce generic post-run strategy drafts.
- The app does less work in the background: global rendering and usage collection are bounded, refreshes run one at a time, and opening a chat loads less.
- Native keychain requests are not repeated after a denied or unavailable authorization; automatic access stays paused until you retry.
- Shared agent sessions are told whether a turn is spoken one-to-one or in a group room, and a fixed rule keeps one-to-one talk out of group rooms. A seat conversation whose journal cannot be found is refused in plain words, and a roster member's dispatched work shares that member's session.
- The Outputs rail lists what earlier runs of a conversation made in a collapsed section, and the phone's list of past outputs keeps files older than three days.
- document.render pages through long documents, stops at a deadline and works without an owner window.
- A held command occurrence, or one whose code step recovery refused it, is parked for the owner's choice instead of being redelivered again and again. AGI waits longer between attempts at the same cause and no longer reads a room's working teammates as a stalled Goal.
- Agent learning: always-on instructions stay within host limits and learning cannot lengthen them, near-duplicate learnings show as one lesson, learning becomes skills with a grounded before/after card, revisions show how their runs ended, and dreaming keeps facts apart from procedure and host-recorded observations apart from model text.
- Mobile remote access keeps working when the Mac's LAN address changes: the relay's local hop now trusts the pinned Desktop certificate by its fingerprint instead of the names frozen into it, and any other certificate is still refused.
- Toolchain detection recognizes repeated work by how often it happened (five or more occurrences in five separate runs, three or more different wordings and a matching tool flow) instead of waiting for three calendar days, and a pass that finds too few observations no longer postpones the next evaluation by a day.
- Graphs One saves for a single piece of work end with it: they are switched off when their Goal ends or after three days without a run (nothing is deleted), and work of the same kind that keeps coming back goes to the Toolchain path.
- AGI opens one incident per stall instead of one per teammate tool, hands the same tactic to a teammate at most three times a day, counts its teammate starts against a Goal's wake budget, and a thrown attempt no longer turns a Goal's AGI off.

This release binds Agentlas OS v1.2.66 at c0acd99be22114569e20bca94bed4540ba046eb4; public runtime asset `hephaestus-runtime-v1.2.66.tar.gz` is pinned at SHA-256 `20019d3ba4df1c540d0ef549c07a82188bd40fe12dafb2f8a6c75cc4bdcc89f7`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.82 — 2026-10-20

- Improves release preparation reliability and access to the pinned Science dependency.
- Corrects Windows package validation when reading nested archive paths.

This release binds Agentlas OS v1.2.66 at c0acd99be22114569e20bca94bed4540ba046eb4; public runtime asset `hephaestus-runtime-v1.2.66.tar.gz` is pinned at SHA-256 `20019d3ba4df1c540d0ef549c07a82188bd40fe12dafb2f8a6c75cc4bdcc89f7`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.81 — 2026-10-19

- Omits npm source maps from the bundled Node runtime while preserving pinned executable and runtime integrity checks.
- Science PDF page previews now include the native Canvas package for each supported desktop architecture.

This release binds Agentlas OS v1.2.66 at c0acd99be22114569e20bca94bed4540ba046eb4; public runtime asset `hephaestus-runtime-v1.2.66.tar.gz` is pinned at SHA-256 `20019d3ba4df1c540d0ef549c07a82188bd40fe12dafb2f8a6c75cc4bdcc89f7`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.80 — 2026-10-19

- Choosing an agent for a seat lists only agents registered on this computer. A Hub or Agent Cloud agent you downloaded counts as local. The Hub menu has a Download button on agents and teams whose author allows it, and a My Cloud tab; Agent Cloud agents that are not on this computer have a Download button in the organisation tree too.
- A Hub or cloud teammate that cannot join a group conversation is refused with what to do instead.
- Hub staffing accepts the extra fields the Agentlas OS engine really answers, and a run blocked for lack of a signed-in Agentlas Browser tells you how to continue.
- A Goal admitted for a message or a service run follows the host's retries and recoveries of that run. Local models keep their tool approvals, restart by themselves after an unexpected engine exit with the context you asked for, and a run the exit interrupts says why. Automatic local context never exceeds what the app can serve.
- A one-to-one conversation with a seat continues that seat's journal; turns on a shared session wait for each other in a durable line and say plainly when a wait cannot end well.
- App tools name the closest valid tool, argument or value when a call is wrong, refuse a top-level key they do not read, and find the app's own operations from Korean nouns. Image generation refuses what it can before the paid generation. Korean words in patterns get their own word edges.
- Browser login cookies refresh as one login bundle, only for the same sign-in, so the dedicated browser keeps a working session.
- A finished run longer than 400 ledger events is drawn settled, and company Claude execution is bounded by the approved policy expiry.
- This release binds Agentlas OS v1.2.66 at c0acd99be22114569e20bca94bed4540ba046eb4; public runtime asset `hephaestus-runtime-v1.2.66.tar.gz` is pinned at SHA-256 `20019d3ba4df1c540d0ef549c07a82188bd40fe12dafb2f8a6c75cc4bdcc89f7`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.79 — 2026-10-19

- Company agents use organization-scoped mail, reviewed work grants and isolated transfer custody, with retryable setup before an external work effect.
- Goal service turns retain their admitted owner, controller history and checkpoint coordinates; refusal states explain why work did not start.
- Claude result handling preserves the conversation receipt and usage when background work finishes, and local models recover after an unexpected engine exit.
- One and Work views list outputs beyond the initial event window of long runs and preserve the latest saved bytes.
- Finance preserves selected listing evidence, recovers incomplete response steps and presents allocation results clearly.
- This release binds Agentlas OS v1.2.66 at c0acd99be22114569e20bca94bed4540ba046eb4; public runtime asset `hephaestus-runtime-v1.2.66.tar.gz` is pinned at SHA-256 `20019d3ba4df1c540d0ef549c07a82188bd40fe12dafb2f8a6c75cc4bdcc89f7`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.78 — 2026-10-19

- Agentlas Finance activates bundled workflows after explicit owner consent, supports reviewed portfolio imports and retirement planning, and keeps scenario assumptions visible.
- Computed Finance reports must add an interpretation before reporting completion; incomplete writing preserves the computed chart and identifies the remaining work.
- Repeated work can become a Toolchain draft under model judgment. Exact conversation-scoped trials earn callability through successful use, and withdrawing a draft stops an awaiting trial.
- Supported image inputs reach their selected runtime; unsupported image runtimes return an explicit refusal. Local model tool calls retain their native approval lineage.
- Split panes use the available answer space, and output entries open the latest save of the same file on Desktop and the phone.
- Finance plugin builds retain identical runtime bytes across dependency symlink locations.
- This release binds Agentlas OS v1.2.66 at c0acd99be22114569e20bca94bed4540ba046eb4; public runtime asset `hephaestus-runtime-v1.2.66.tar.gz` is pinned at SHA-256 `20019d3ba4df1c540d0ef549c07a82188bd40fe12dafb2f8a6c75cc4bdcc89f7`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.77 — 2026-10-19

- Carries forward the Finance, document, Goal, Science and empty-panel improvements from the 1.3.75 and 1.3.76 source releases. Neither version published installers.
- Windows package preparation uses the built-in archive extractor for the private Node and npm runtime, avoiding Git Bash archive path interpretation.
- Node and npm archive, executable and complete-tree integrity checks remain pinned.
- This release binds Agentlas OS v1.2.66 at c0acd99be22114569e20bca94bed4540ba046eb4; public runtime asset `hephaestus-runtime-v1.2.66.tar.gz` is pinned at SHA-256 `20019d3ba4df1c540d0ef549c07a82188bd40fe12dafb2f8a6c75cc4bdcc89f7`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.76 — 2026-10-19

- Carries forward the Finance, document, Goal and Science improvements from the 1.3.75 source. No 1.3.75 installers were published.
- Empty output panels release their unused space while pending file opens and the task drawer remain reachable.
- Windows package preparation selects system commands explicitly and restricts temporary log directories and files to the runner identity.
- This release binds Agentlas OS v1.2.66 at c0acd99be22114569e20bca94bed4540ba046eb4; public runtime asset `hephaestus-runtime-v1.2.66.tar.gz` is pinned at SHA-256 `20019d3ba4df1c540d0ef549c07a82188bd40fe12dafb2f8a6c75cc4bdcc89f7`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.75 — 2026-10-18

- Includes the organization account improvements prepared for 1.3.74, which was not published.
- Agentlas Finance adds modular analysis and HTML reports in the selected language.
- The Document tab can render slides, pages and sheets as images for review, and PowerPoint files support tables and speaker notes.
- Claude Code targets 80% of the selected model's known context window and respects an earlier limit enforced by the CLI.
- A Goal strategy review remains valid when the same run enters a waiting checkpoint; failures retain their cause.
- Science sends a smaller research notebook context while preserving saved records and access to the complete notebook.
- Completed kernel analyses with retained code and input/output bytes receive separate reproduction and methods review assignments, including analyses without an artifact copy. Review completion and scientific status remain explicit.
- Earthquake b-value analyses reject magnitude samples with too little variation instead of reporting a misleading precise fit. Moving windows and aftershock analyses preserve supported results and identify estimates that cannot be made.
- The updated Earth Science tools continue to read previously saved USGS catalogs and verify their original request receipts.
- This release binds Agentlas OS v1.2.66 at c0acd99be22114569e20bca94bed4540ba046eb4; public runtime asset `hephaestus-runtime-v1.2.66.tar.gz` is pinned at SHA-256 `20019d3ba4df1c540d0ef549c07a82188bd40fe12dafb2f8a6c75cc4bdcc89f7`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.74 — 2026-10-18

- Organization accounts use a clearer workspace layout, with a charcoal navigation column, readable organization rows and selected-organization details.
- Organization settings remain scrollable in a small Desktop window, so account actions and organization sign-out stay reachable.
- The organization entry and account screens share the same typography, spacing and language support while keeping the existing permission and session boundaries.
- This release binds Agentlas OS v1.2.66 at c0acd99be22114569e20bca94bed4540ba046eb4; public runtime asset `hephaestus-runtime-v1.2.66.tar.gz` is pinned at SHA-256 `20019d3ba4df1c540d0ef549c07a82188bd40fe12dafb2f8a6c75cc4bdcc89f7`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.73 — 2026-10-18

- Agentlas Finance is a new workspace in the side navigation: collect the assets you follow and your own data, check the sources behind each figure, and build analyses, dashboards and reports with AI edits you can review and undo.
- Your direction starts ahead of teammate reports. Quitting the app or restarting for an update carries waiting directions over instead of cancelling them, and teammate work a restart cut off is reported.
- A Goal continuation that failed is retried as a fresh run instead of being set aside.
- Files that installed teams, firms and swarm workers make reach One's Outputs, including narrations, provider files and finished video jobs. A file saved twice in one run is one output.
- A firm's production and review members read your actual request, not only the CEO's brief.
- The phone gets failure and approval notices for background runs, accepts the exact run you are looking at, and shows recent outputs again.
- In a Work room, Agentlas Light, your own API key and local models can use the tool menu and the browser behind it.
- In the Document tab, spreadsheets can rename and delete sheets, set number formats (such as 45,000원) and add bar, line and pie charts. Asking to open a document that does not exist yet points to creating it.
- A screen image an app feature returns reaches the model whole instead of as cut-off text, on runtimes that read images; the capture is cleared after three days.
- A One room whose latest run made files no longer keeps a blank 300px column beside the conversation.
- Organization settings refresh their current access while open, preserve drafts within the same organization, and close the previous display as soon as the account or organization changes.
- Returning to personal space opens One. An uncertain organization selection no longer prevents signing out of its original session, and requests with an unknown outcome are not automatically repeated.
- After the original report connection is fully closed, a new connection can start with fresh native approval. Previous approvals and unconfirmed deliveries remain closed.
- Organization settings follow the app language. History, learning and organization execution open their existing Web page when their native view is unavailable.
- 1.3.71 and 1.3.72 were not published; this release includes them.
- This release binds Agentlas OS v1.2.66 at c0acd99be22114569e20bca94bed4540ba046eb4; public runtime asset `hephaestus-runtime-v1.2.66.tar.gz` is pinned at SHA-256 `20019d3ba4df1c540d0ef549c07a82188bd40fe12dafb2f8a6c75cc4bdcc89f7`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.70 — 2026-10-18

- Long Goal turns on Claude Code no longer end red as "uncertain": each pass settles at its own result, and the helpers it starts run to the end inside the pass instead of being cut off.
- Team workers start with their tools. Before, a resumed Goal's task force could fail to start every worker.
- Workers on Agentlas Light, your own API key or a local model can reach the app's own features (automations, documents, media): the entry is listed directly, and searching for an app feature finds it.
- An automation you set up keeps working: its agent is brought back if it was archived, it is never auto-archived while the automation is on, and a step that answered without doing its work gets the retry it was promised.
- A direction you send while a Goal is waiting is kept for its next turn and shows as delivered; a queued direction is never dropped without saying why, and a held one can be taken back.
- In Work, sending is no longer blocked forever after an earlier request whose start was uncertain, and your message waits ahead of reports the app queued in the same chat.
- When several images are made at once, each job gets its own image.
- Claude Code conversations move to a fresh session before the window fills, and a new session does not immediately move again.
- Turning a connector off or disconnecting it ends its sessions like a sign-out, and looking up connectors no longer asks for the keychain.
- Toolchains work in a personal install, and Korean screens use plain words instead of internal terms.
- This release binds Agentlas OS v1.2.66 at c0acd99be22114569e20bca94bed4540ba046eb4; public runtime asset `hephaestus-runtime-v1.2.66.tar.gz` is pinned at SHA-256 `20019d3ba4df1c540d0ef549c07a82188bd40fe12dafb2f8a6c75cc4bdcc89f7`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.69 — 2026-10-18

- Answering a question card runs with the permission of the run that asked it. Before, an answer given right after a teammate's report could run read-only and could not render or run commands.
- Your next message runs with your own last turn's permission, not with a read-only background turn's, and a Work answer no longer takes a narrower permission because of words in it.
- Question cards behave: an answered card does not come back, "항상 승인" answers once, a question replaced by a newer one says so, and an answer whose turn did not start returns to the message box instead of disappearing.
- A message you sent during a run that was held after a restart returns to the message box, instead of a card you could not act on.
- Old browser screenshots in One and Work no longer turn into empty boxes; the saved copies are kept out of the folder Playwright cleans up.
- When the computer is busy, a slow check for the Codex command no longer counts as "not installed", so team work is not cut off.
- A teammate whose command fails at its sandbox limit gets more access from the room instead of giving up, and a plural guess at an app operation finds the right one.
- This release binds Agentlas OS v1.2.66 at c0acd99be22114569e20bca94bed4540ba046eb4; public runtime asset `hephaestus-runtime-v1.2.66.tar.gz` is pinned at SHA-256 `20019d3ba4df1c540d0ef549c07a82188bd40fe12dafb2f8a6c75cc4bdcc89f7`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.68 — 2026-10-18

- A teammate that works through Agentlas Light, an API key or a local model gets credit for the files it writes and the Python tests it runs. Before, such a team could finish the work and still end "not complete".
- When One or an automation asks the app for a long list, such as every automation or a long run history, it sees the whole list: the items that do not fit stay in place by name instead of being cut off, so a weekly summary no longer covers only the first few. One can also count an automation's runs over a period.
- Asking the app for an operation that does not exist suggests the closest real ones.
- An app request made without arguments from a background turn works, and no longer drops the background connection for a moment.
- Science no longer shows a right panel. The Preview tab added in 1.3.67 is removed; Science turns can still edit office documents.
- Other fixes: reading a chat's Alive state during startup no longer fails; a Science run no longer receives Work's team policy; a teammate report held while a Goal waited is settled instead of staying failed.
- This release binds Agentlas OS v1.2.66 at c0acd99be22114569e20bca94bed4540ba046eb4; public runtime asset `hephaestus-runtime-v1.2.66.tar.gz` is pinned at SHA-256 `20019d3ba4df1c540d0ef549c07a82188bd40fe12dafb2f8a6c75cc4bdcc89f7`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.67 — 2026-10-18

- A daily Goal you start with /goal can wait for its next day. Before, its wait was refused, so it kept checking the same state and posting the same report in the room all night.
- A teammate's browser step that needs approval runs when the team works in the background. Before, every such step was cancelled.
- A teammate's report that arrives while a Goal is waiting is delivered once with its next turn, instead of being sent again as a failed report.
- A team's checker that ran the tests is counted as having run them, including Codex and runs that shorten or pipe the test output. Before, the team could finish its work and still end "not complete".
- An automation run that finished and was judged fine is no longer treated as stuck. Read-only monitors stop switching models every other run.
- A room's final answer no longer shows a raw access marker or a leftover memory block.
- Listening to audio and video works when the app cannot find ffmpeg on its own path.
- Science's right panel shows a read-only Preview of your manuscript drafts and data tables.
- Other fixes: a removed automation's queued run stops cleanly; One Memory loads after the app's data folder moves; an app operation called without a required value is refused instead of answering empty; screenshots work on zoomed pages.
- This release binds Agentlas OS v1.2.66 at c0acd99be22114569e20bca94bed4540ba046eb4; public runtime asset `hephaestus-runtime-v1.2.66.tar.gz` is pinned at SHA-256 `20019d3ba4df1c540d0ef549c07a82188bd40fe12dafb2f8a6c75cc4bdcc89f7`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.66 — 2026-10-17

- When a Goal resumes after a failed turn, it carries the message you sent that was never answered. Before, the app's own status notices counted as an answer and your message was dropped from the resumed turn.
- The result panel opens when you press its button in a teammate's seat, showing the Activity tab when nothing else is open.
- This release binds Agentlas OS v1.2.66 at c0acd99be22114569e20bca94bed4540ba046eb4; public runtime asset `hephaestus-runtime-v1.2.66.tar.gz` is pinned at SHA-256 `20019d3ba4df1c540d0ef549c07a82188bd40fe12dafb2f8a6c75cc4bdcc89f7`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.65 — 2026-10-17

- A finished app is no longer reported "not complete" only because a check that only you can do in person (on your own phone or account) is left. It is listed as something for you to check.
- Your message in a Goal chat resumes a paused Goal, or takes over one the app has just queued, instead of failing.
- A direction you queue in a room starts even when a teammate's last task failed.
- A scheduled step whose chat is busy with another run waits for the chat instead of failing.
- A room's final answer no longer mistakes an earlier request in the conversation for the one it is answering.
- Spreadsheet formulas compute in the Document tab and are saved with their results, and Science can edit office files there.
- This release binds Agentlas OS v1.2.66 at c0acd99be22114569e20bca94bed4540ba046eb4; public runtime asset `hephaestus-runtime-v1.2.66.tar.gz` is pinned at SHA-256 `20019d3ba4df1c540d0ef549c07a82188bd40fe12dafb2f8a6c75cc4bdcc89f7`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.64 — 2026-10-17

- A Goal you start with /goal in a busy room keeps going after it stops. Before, a room with many earlier turns could leave it waiting with a message that no model could be started.
- A message you send while a team is working is never dropped. If the running work cannot take it, it becomes the next turn.
- A message that asks for something unrelated no longer joins the Goal already running in that chat.
- When a room's reviewer names fixable problems, the team fixes them once and the review runs again before the room reports.
- npm install works for workers in every write sandbox, through a cache folder that belongs to Agentlas.
- A Claude Code worker can read its own agent package, and Work streams text more smoothly.
- This release binds Agentlas OS v1.2.66 at c0acd99be22114569e20bca94bed4540ba046eb4; public runtime asset `hephaestus-runtime-v1.2.66.tar.gz` is pinned at SHA-256 `20019d3ba4df1c540d0ef549c07a82188bd40fe12dafb2f8a6c75cc4bdcc89f7`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.63 — 2026-10-17

- A new Document tab shows the AI editing xlsx, docx, pptx, hwpx and hwp files live and saves them in their original format, with Undo and Redo. It can also create a blank A4 document.
- API-key and local-model workers get a shell at write permission, confined to the working folder, as subscription CLI workers already do.
- On API-key and local-model runs, one failed tool call (a command that exits non-zero, or a call refused before it starts) no longer blocks every later write in the same task.
- The first launch after an install starts the background service once, so personal messages work without a restart.
- Asking One for a recurring automation inside a Goal that has no deadline now creates it. A registration the app refuses now tells you why instead of staying at "setting up".
- A team whose own independent check fails repairs the named problems once before it reports.
- A teammate's live answer streams as it is written, and old storage (unused judgment verdicts, idle mirrored CLI folders) is cleaned up after 30 days.
- This release binds Agentlas OS v1.2.66 at c0acd99be22114569e20bca94bed4540ba046eb4; public runtime asset `hephaestus-runtime-v1.2.66.tar.gz` is pinned at SHA-256 `20019d3ba4df1c540d0ef549c07a82188bd40fe12dafb2f8a6c75cc4bdcc89f7`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.62 — 2026-10-17

- Hope's first personal message after launch no longer fails while the background service is still attaching.
- Includes the bundled engine Agentlas OS 1.2.66 from 1.3.59, which was not published separately.
- This release binds Agentlas OS v1.2.66 at c0acd99be22114569e20bca94bed4540ba046eb4; public runtime asset `hephaestus-runtime-v1.2.66.tar.gz` is pinned at SHA-256 `20019d3ba4df1c540d0ef549c07a82188bd40fe12dafb2f8a6c75cc4bdcc89f7`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.61 — 2026-10-17

- A teammate's tool call is accepted whichever field names it uses for the operation and its arguments, so a found tool is no longer refused as unknown.
- Includes the 1.3.60 changes, which were not published separately: relevance-ranked tool search, a team list that says whether each teammate can start, the listening tool for Claude Code teammates, and the phone's full decision list.
- This release binds Agentlas OS v1.2.66 at c0acd99be22114569e20bca94bed4540ba046eb4; public runtime asset `hephaestus-runtime-v1.2.66.tar.gz` is pinned at SHA-256 `20019d3ba4df1c540d0ef549c07a82188bd40fe12dafb2f8a6c75cc4bdcc89f7`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.60 — 2026-10-17

- Tool search ranks results by relevance, so the operation that answers the request comes first.
- One's team list says whether each teammate can start now, so an old failure label no longer keeps One from using a teammate.
- Claude Code teammates can find the listening tool and check audio themselves.
- A phone that skips a malformed decision row still receives the full decision list.
- This release binds Agentlas OS v1.2.66 at c0acd99be22114569e20bca94bed4540ba046eb4; public runtime asset `hephaestus-runtime-v1.2.66.tar.gz` is pinned at SHA-256 `20019d3ba4df1c540d0ef549c07a82188bd40fe12dafb2f8a6c75cc4bdcc89f7`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.59 — 2026-10-17

- The bundled engine moves to Agentlas OS 1.2.66: one malformed message no longer stops its tool server, and paths a model supplies must stay inside the folders you approved.
- Engine sign-in refreshes its token once across processes and opens only the configured hub.
- Memory curation confirms the owner before it writes.
- On Windows, the engine locks its goal store, checks running processes and names its command wrappers correctly.
- The Build page shows its progress again, and a reconnected build follows only its own run.
- A phone that draws checklists receives the runtime's plan events.
- This release binds Agentlas OS v1.2.66 at c0acd99be22114569e20bca94bed4540ba046eb4; public runtime asset `hephaestus-runtime-v1.2.66.tar.gz` is pinned at SHA-256 `20019d3ba4df1c540d0ef549c07a82188bd40fe12dafb2f8a6c75cc4bdcc89f7`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.58 — 2026-10-17

- Writing to an agent that has already exited no longer takes down the app or its background service.
- Sending a turn no longer waits for the runtime sign-in check; it runs beside the turn, at most once a minute.
- Connector sign-in opens your own browser and waits up to ten minutes for you to finish.
- When a message cannot be sent, the app says why in plain words instead of showing an internal code.
- Every change to a chat's model chip is recorded: who changed it, from what, to what.
- Connector sign-ins refresh one at a time across the app and its background service, so two refreshes no longer collide.
- Desktop answers the phone's connector screen (list, switch, add, test), and the phone can see which chat is your personal One.
- Full One suggestion and improvement stores retire old rows instead of refusing new ones.
- On Windows, the background service, keychain recovery and Goal verification handle Windows paths correctly.
- Chrome import no longer freezes on a macOS Keychain prompt, and removing downloads also deletes their files.
- Local control servers compare secrets in constant time and refuse requests addressed to another host.
- Database upgrade backups stay capped at three, and logs hide Windows profile paths as well.
- This release binds Agentlas OS v1.2.65 at 8b303608eea746e7ea8d7560890816784bdaa86c; public runtime asset `hephaestus-runtime-v1.2.65.tar.gz` is pinned at SHA-256 `7dae16f12a78515dfa7adbc732197e26aa06a2cd413452e81b2675450caba7de`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.57 — 2026-10-17

- A step that keeps working past an hour is no longer cut off; only a step that has stopped making progress is ended.
- "Always approve" on a decision card appears only for yes-or-no questions and never picks one of a question's real choices for you; turn on approval for the whole chat from the composer's permission menu.
- A second message sent right after reloading the window is no longer left unsent.
- Turns that only used tools and wrote no text now finish normally on every runtime.
- A strategy change that would alter an agent's instructions waits for your approval; schedule-only changes apply on their own.
- Screen assets download only from public https addresses, autofill checks the page it writes into, and local control tokens are compared safely.
- Telegram pairs with a t.me start link, Windows previews and background tasks work, model downloads stop cleanly when the disk is full, and long Korean documents export to PDF without extra tools.
- One's home shows the model chip, and the room discussion engine stays off when routing is off.
- This release binds Agentlas OS v1.2.65 at 8b303608eea746e7ea8d7560890816784bdaa86c; public runtime asset `hephaestus-runtime-v1.2.65.tar.gz` is pinned at SHA-256 `7dae16f12a78515dfa7adbc732197e26aa06a2cd413452e81b2675450caba7de`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.56 — 2026-10-17

- Storage cleanup no longer deletes the records that keep an automation chain from running twice. In 1.3.54 a chained automation could run again on month-old output (sending mail or posting again) once those records were older than 30 days.
- A connector whose key is already saved, such as ElevenLabs, no longer asks you to sign in again.
- Includes everything in 1.3.55, which was not published: team automations wait for their team, keyed services are called by Agentlas so the key never reaches a model, uploads are recorded per video, interrupted runs never repeat an upload, and finished work no longer ends as "not complete" over a minor choice.
- This release binds Agentlas OS v1.2.65 at 8b303608eea746e7ea8d7560890816784bdaa86c; public runtime asset `hephaestus-runtime-v1.2.65.tar.gz` is pinned at SHA-256 `7dae16f12a78515dfa7adbc732197e26aa06a2cd413452e81b2675450caba7de`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.55 — 2026-10-17

- A saved automation's team step waits for the team's results before moving on; before, daily team automations finished without the work they started.
- Services that need a stored key, such as ElevenLabs voices, are called by Agentlas itself, so the key never reaches a model; teammates can also listen to audio when they review it.
- Every video upload is recorded per video, and a second upload of the same video is refused.
- Automations no longer ask you to pick a project, and a run cut off by the app closing resumes only the steps that are safe to repeat, never an upload.
- Finished work no longer ends as "not complete" over a minor choice: choices with no outside effect take their safe default, and only real owner decisions are left for you.
- "database is locked" errors during long runs are fixed at their cause, and Codex turns on Windows no longer fail to start because of a command line that was too long.
- Screen assets download only from public https addresses, autofill checks the page it writes into, and built-in connectors start from a verified file.
- A strategy change that would alter an agent's instructions waits for your approval; schedule-only changes apply on their own.
- Telegram pairs with a t.me start link, Windows previews and background tasks work, model downloads stop cleanly when the disk is full, long Korean documents export to PDF without extra tools, and old trigger records and Telegram attachment copies are cleaned up.
- This release binds Agentlas OS v1.2.65 at 8b303608eea746e7ea8d7560890816784bdaa86c; public runtime asset `hephaestus-runtime-v1.2.65.tar.gz` is pinned at SHA-256 `7dae16f12a78515dfa7adbc732197e26aa06a2cd413452e81b2675450caba7de`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.54 — 2026-10-17

- A teammate that stops mid-reply no longer throws away the room's finished work; the room continues once and reports what the team did.
- A teammate stuck repeating itself is stopped and asked once for a short report, instead of running on for an hour and ending the room's run.
- Your first message in a room survives a reload or restart and is sent exactly once, and a room no longer stays locked after a reload.
- When an automation's check fails, it redoes the checked step or stops once with the reason, instead of re-checking the same result again and again.
- An access card nobody answered is recorded as expired, not as your refusal, and no longer blocks later cards.
- Antigravity steps return structured results and run their browser work in the step's own folder.
- Private keys in logs and results are masked with their full body and nothing else around them.
- The personal One no longer shows up in the session list.
- A busy local store, an overloaded local model, and a connector key stored for one connection are each handled where they occur instead of failing the turn.
- This release binds Agentlas OS v1.2.65 at 8b303608eea746e7ea8d7560890816784bdaa86c; public runtime asset `hephaestus-runtime-v1.2.65.tar.gz` is pinned at SHA-256 `7dae16f12a78515dfa7adbc732197e26aa06a2cd413452e81b2675450caba7de`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.53 — 2026-10-16

- Usage figures follow a sign-in you make outside Agentlas (in a terminal or the vendor's own app) within 30 seconds; before, the previous account's figures stayed until a usage screen was opened.
- A Codex reply cut off by the output limit continues in the same conversation instead of failing the turn.
- When a run is refused before it starts, the real reason is kept, a brief rate limit retries by itself, and a recovery runs once per cause instead of on every hiccup.
- Teammates on API and local models can name files by the folder's full path.
- Antigravity conversations whose stored session is gone continue with the chat's history, and Stop ends them cleanly.
- Claude shows its own progress checklist, and Claude follow-ups that use the Agentlas Browser reuse the running session.
- Connectors installed from the Hub no longer read your global keys.
- Telegram pairs only with messages sent after you connect it, only the person who paired a group can run or change it, a failed run no longer silences the bot, and /stop and /status answer while a run is going.
- Messages saved in the same instant keep their order everywhere, including the phone.
- Toolchain proposals work on Claude and Codex again, and Antigravity applies the effort you choose.
- A folder trigger runs once per burst of changes instead of once per file, and a turn that writes files no longer waits for the folder index.
- Local models come back after a conflict over who runs them clears, and the Agent Cloud list recovers from a failed rename.
- This release binds Agentlas OS v1.2.65 at 8b303608eea746e7ea8d7560890816784bdaa86c; public runtime asset `hephaestus-runtime-v1.2.65.tar.gz` is pinned at SHA-256 `7dae16f12a78515dfa7adbc732197e26aa06a2cd413452e81b2675450caba7de`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.52 — 2026-10-16

- Teammates in a room set to an API model, such as Agentlas Light, can read and write files and use their tools again; before, every tool call came back "not approved for this run".
- When you name a folder for a room's task, the team works in that folder; if a teammate needs more access, the room asks you once (or proceeds when the chip already allows it) instead of ending with "say keep going".
- A second step of a saved automation in the same chat runs again; before, it was refused before starting and held as "may have acted".
- Follow-ups in Work projects and in Codex and Claude chats reuse the running session instead of refusing or starting over, a message you queue is sent once, and a new conversation no longer loses itself and another when the app makes room for it.
- Hope's personal window shows its model chip, and every Hope turn runs the model the chip shows.
- After an update or a relaunch, the app reopens the screen you were on instead of Work home.
- A room's first plan no longer spends an extra round when it splits a team into passes.
- API and local models get what each provider accepts, see images from tools, report the effort actually applied, and keep long tool runs going.
- Capabilities show Korean text in the Korean interface, and the update card says only "Release notes".
- This release binds Agentlas OS v1.2.65 at 8b303608eea746e7ea8d7560890816784bdaa86c; public runtime asset `hephaestus-runtime-v1.2.65.tar.gz` is pinned at SHA-256 `7dae16f12a78515dfa7adbc732197e26aa06a2cd413452e81b2675450caba7de`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.51 — 2026-10-16

- Teammates in a room set to an API model, such as Agentlas Light, can read and write files and use their tools again; before, every tool call came back "not approved for this run" and the team stopped without doing the work.
- This release binds Agentlas OS v1.2.65 at 8b303608eea746e7ea8d7560890816784bdaa86c; public runtime asset `hephaestus-runtime-v1.2.65.tar.gz` is pinned at SHA-256 `7dae16f12a78515dfa7adbc732197e26aa06a2cd413452e81b2675450caba7de`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.50 — 2026-10-16

- New messages keep starting after the app briefly loses its link to the background service; before, nothing could start until you restarted Agentlas.
- Agentlas Light keeps going when the model names a tool used earlier in the conversation (for example after you switch a chat from Codex to Light); before, the reply was thrown away and the turn failed.
- A brief hiccup while starting a team no longer replaces your message with a recovery reply, and turns Agentlas starts on its own stay within the permission shown on the chip.
- A follow-up question no longer gets "nothing left to do" when the previous turn's connection dropped before it started; the question itself is answered.
- Memory organizing in the background works again, and a pass that fails says why.
- Agentlas finds its background service when its data folder is reached through a link.
- This release binds Agentlas OS v1.2.65 at 8b303608eea746e7ea8d7560890816784bdaa86c; public runtime asset `hephaestus-runtime-v1.2.65.tar.gz` is pinned at SHA-256 `7dae16f12a78515dfa7adbc732197e26aa06a2cd413452e81b2675450caba7de`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.49 — 2026-10-16

- The model you pick for a team room now runs the whole room: its teammates and the turns Agentlas starts on its own (continuing a Goal, recovering, reporting) use that model and its effort, instead of quietly falling back to the default worker list. If that model can't run right now, you're told why instead of getting a different one.
- A team-room message with a file attached starts with its team again; a refused start now keeps its real cause instead of showing that the conversation changed.
- Agentlas keeps its own disk use small: step-by-step render frames are removed once the finished video exists and nothing has changed for a while, detailed run logs are trimmed after 3 days, and coding-tool transcripts of chats you haven't used for 30 days are removed. Your results, conversation text and settings are never deleted.
- Updating while the app is busy no longer skips the recovery copy.
- A conversation whose coding-tool transcript is gone continues in a fresh session instead of failing.
- The usage meter counts the coding-tool runs Agentlas makes for you.
- This release binds Agentlas OS v1.2.65 at 8b303608eea746e7ea8d7560890816784bdaa86c; public runtime asset `hephaestus-runtime-v1.2.65.tar.gz` is pinned at SHA-256 `7dae16f12a78515dfa7adbc732197e26aa06a2cd413452e81b2675450caba7de`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.48 — 2026-10-16

- Automations that run several agent steps on the same conversation finish again; the second step was refused as "another run" every time.
- An automation saved by a team room can work with that room's team — start a teammate session and read its result — within the automation's own permission, so daily team production runs again.
- Background checks no longer burn your Codex quota: memory organizing backs off and stops retrying after repeated failures, and quick judgments (tool selection, automation reflection, memory) work again after Codex's provider started sending a new kind of message.
- A failed automation step explains what happened in plain words in your language instead of showing an internal code.
- A team room's request is marked finished or stopped when its work ends, so the next message in that room starts fresh instead of joining a stale request.
- Problems that can never resolve on their own (no remaining recovery path) are handed to you instead of retrying forever.
- When you switch a conversation from a Codex or Claude model to Agentlas Light or your own API key, tools used earlier in that conversation keep working.
- Agents in a run reach One Team, mail, the browser and screen control only through that run's own connection; a run without them gets a clear refusal instead of a tool that never answers.
- The automation browser no longer downloads Chrome's 4 GB built-in AI model, and browser caches stay within a fixed size.
- This release binds Agentlas OS v1.2.65 at 8b303608eea746e7ea8d7560890816784bdaa86c; public runtime asset `hephaestus-runtime-v1.2.65.tar.gz` is pinned at SHA-256 `7dae16f12a78515dfa7adbc732197e26aa06a2cd413452e81b2675450caba7de`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.47 — 2026-10-16

- Includes everything planned for 1.3.46, which was not published.
- When Hope works in another app on a Mac, its panel moves to the right edge at full height and the app fills the space to its left. A small badge on the app says Hope is working and turns to Done when it finishes, and a name label follows the pointer Hope moves.
- Team members no longer stop to ask you questions in the middle of a team task. They decide the details themselves; if one still needs your decision, the task is reported as unfinished with that question, instead of being counted as done.
- Saved conversations, directions queued from your phone and finished previews keep working after you restart your Mac, instead of starting over or being refused as a changed folder.
- Activity lines in One and Work read plainly: process and connection chatter is gone, teammates appear by name, and team steps say who got the work, who returned it and who is retrying.
- Agentlas Light, Normal and Hard, and your own Anthropic or Google keys, no longer fail a turn when a reply reaches the output limit. The reply continues where it stopped, so long answers and files are written in full.
- Pressing the update button when an older download is waiting now downloads the current version, installs it and restarts, without a second press.
- Old database copies made during upgrades are cleaned up again after a restart of the Mac. The first start after this update can take up to about 30 seconds longer while old copies are removed.
- This release binds Agentlas OS v1.2.63 at 70b53f0714865617ca5a4947fbd8c113078d572f; public runtime asset `hephaestus-runtime-v1.2.63.tar.gz` is pinned at SHA-256 `16589f4d43e98c5bdd15e8c6f01acd62174f55cad6a3507fe21464bc4b58187e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.46 — 2026-10-16

- Includes everything planned for 1.3.45, which was not published.
- Team rooms finish their work again: a teammate that said a sentence before its result no longer has the whole result thrown away, and a result in an unexpected shape is kept as partial work instead of stopping the steps after it.
- The model shown in a room's message box is that room's own model, and opening an empty room no longer shows another room's message.
- This release binds Agentlas OS v1.2.63 at 70b53f0714865617ca5a4947fbd8c113078d572f; public runtime asset `hephaestus-runtime-v1.2.63.tar.gz` is pinned at SHA-256 `16589f4d43e98c5bdd15e8c6f01acd62174f55cad6a3507fe21464bc4b58187e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.45 — 2026-10-16

- One and Work fold each turn to one line that says what is happening now and how long it has taken. When the runtime keeps a checklist (Codex, ACP or Claude task tools), it shows as steps that tick off, and the checklist is still there when you reopen the chat. Failures and approvals waiting for you stay visible while folded.
- A stopped or unanswered run no longer shows a check mark.
- This release binds Agentlas OS v1.2.63 at 70b53f0714865617ca5a4947fbd8c113078d572f; public runtime asset `hephaestus-runtime-v1.2.63.tar.gz` is pinned at SHA-256 `16589f4d43e98c5bdd15e8c6f01acd62174f55cad6a3507fe21464bc4b58187e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.44 — 2026-10-15

- Sending to a chat that is still busy tells you it is busy again, instead of asking you to check the model connection or usage.
- Run now on a graph automation from your paired phone starts the run again, instead of being refused before its first step.
- A chat whose background service stopped in the middle of an answer takes your next message, instead of staying stuck as pending.
- Unattended runs no longer ask an owner who is not there; they report what they need instead.
- API and local-model runtimes receive the same turn context as the subscription runtimes, and reuse of what One learned works again for newly learned memory.
- The graph interview offers only services Agentlas can connect, and Build answers from older mobile apps keep all of their questions.
- This release binds Agentlas OS v1.2.63 at 70b53f0714865617ca5a4947fbd8c113078d572f; public runtime asset `hephaestus-runtime-v1.2.63.tar.gz` is pinned at SHA-256 `16589f4d43e98c5bdd15e8c6f01acd62174f55cad6a3507fe21464bc4b58187e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.43 — 2026-10-15

- The Agentlas harness now drives every runtime the same way: compact prompt modules with typed tools instead of long instructions, sessions that carry over for API, local models, Antigravity and Terminal runs, and one schema for every app operation.
- When a browser or computer action is blocked by a macOS, Windows or Linux permission, the app shows which permission is missing and opens the right settings page; it never turns a permission on by itself.
- Messages start after the shared memory-store upgrade, and switching back to a room no longer restarts an already rejected team reservation or flashes a temporary Stop button.
- The next direction and later Goal, team and Graph work no longer wait for an older completion or effect receipt; semantic checks have a five-minute budget.
- Automation results can go to your personal review, the background service keeps the Alive clock, connectors keep a stable identity across runs, and video jobs resume without resubmitting.
- Many smaller fixes across One, Work, rooms, Graphs and Goals.
- This release binds Agentlas OS v1.2.63 at 70b53f0714865617ca5a4947fbd8c113078d572f; public runtime asset `hephaestus-runtime-v1.2.63.tar.gz` is pinned at SHA-256 `16589f4d43e98c5bdd15e8c6f01acd62174f55cad6a3507fe21464bc4b58187e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.40 — 2026-10-15

- Your message always starts: a slow pre-check no longer refuses it, and a refused automatic retry is no longer resent several times a second, which made a room flicker between working and idle.
- Agents use only Agentlas's own skills, plugins and connectors. Skills, plugins, hooks, memory and connectors you set up in Codex, Claude Code, Cursor and other tools are no longer listed, counted or used by Agentlas runs.
- In the One chat, one Enter sends once: a Korean input Enter no longer sends twice, and an empty Enter no longer stops a running answer or pauses a Goal. Answers the background service writes appear in the open chat right away.
- The released app no longer opens developer tools in its main window, so an agent cannot use them to type into your message box.
- Automations with an agent step run again: each agent step now holds its conversation before it starts, instead of every one being refused since 2026-10-12 and its retries stopping on an unconfirmed worker.
- One's approve, always and reject cards can be answered while a run is going, instead of staying greyed out in a room whose Goal runs continuously.
- When a Goal resumes, it now picks up the message you sent while it was working, instead of continuing with only its old plan.
- You can paste files, images and video from the clipboard into the supervisor One and attach them while a run is going; attachments show as tiles inside the message box, and large photos are shrunk to fit instead of refused.
- Internal stop and continuation notes (interrupted answers, host stops, automatic resume prompts) are no longer shown in One, split panes or Work; real failures and sign-in waits still are.
- "Always approve" now answers only permission prompts; One no longer picks the first option of a real choice on your behalf.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.37 — 2026-10-14

- A Goal with an end closes when its agent declares it complete, unless the completion check finds something actually failed; a check that could not run or stayed unsure no longer keeps it open.
- Your phone again shows live progress, the end of a run and notifications for work the background service runs.
- In the One chat, an answer you interrupted by sending a new message is no longer drawn as a cut-off fragment.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.36 — 2026-10-14

- An automation whose plan you changed no longer fails before it starts because of an older failed run on the previous plan; new runs start fresh on the current plan.
- A Goal's completion check judges what was delivered instead of whether every intermediate tool call was settled, and one failed step of the check no longer stops the rest.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.35 — 2026-10-14

- Agents reply in the language you write in. The app's language setting now only sets menus and screens, and is used for replies only before you have written anything.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.33 — 2026-10-14

- A Goal checked by Codex can now finish: its completion check is no longer cut off by the app's own background review starting at the same moment, and a clean Codex check is accepted.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.32 — 2026-10-14

- When you or an agent edit a local agent's folder, its next run uses the new instructions instead of the version imported earlier.
- An agent can show you the in-app browser page when a step needs you (for example a phone verification); press Open browser to see it.
- In the One chat, an interrupted answer is shown as one quiet line, and the app's own continuation notes are hidden.
- A Goal you accept and close now actually closes, instead of staying open because the app's own progress notes were counted as actions with an unknown result.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.31 — 2026-10-14

- While a Goal waits for your answer to its question, it checks back less and less often instead of asking the same question about once a minute; answering resumes it right away.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.30 — 2026-10-14

- The Agentlas browser no longer stops working partway through a long Goal: each agent pass now hands its browser session back, so a run that passed more than eight times keeps its browser instead of reporting it as not connected until the app restarts.
- A Goal's completion check no longer fails with "database is locked" while the background service is writing, so your queued directions are no longer refused right after it.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.29 — 2026-10-14

- A paused or blocked Goal resumes on its own after the app restarts, instead of failing every retry with "database is locked" while the background service is writing.
- Agents can upload files larger than 50 MB (for example a long video) through the Agentlas browser.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.28 — 2026-10-13

- When an agent's turn ends without its completion signal, the message now leads with the provider's own reason when it sent one (for example a model at capacity), for Codex, Claude Code and ACP agents.
- A teammate's activity shows one line per command it ran instead of repeating the tool name.
- The queued-direction strip no longer shows a hidden attachment marker after your words.
- Dashboard model cards are cleaner: no status words, usage as a short figure, credits as a coin and a compact number, and Connect on the title row for cards that are not connected.
- An open output panel with nothing to show no longer leaves an empty column.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.27 — 2026-10-13

- A new tools page: plugins, connectors and skills in one place, with real brand logos, a detail view for each, and sign-in and skill viewers that open in place.
- A teammate's 1:1 conversation also shows the work it did in group rooms, marked with the room.
- The app now records each change to the Agentlas browser's Google sign-in (cookie names and causes only, never values) so the cause of repeated sign-outs can be found.
- Typing Korean and pressing Enter sends with one press in every chat box (Japanese and Chinese conversion still confirms first).
- Every button, tab, chip, menu item and list row that turns gray when you hover, press or select it now keeps room around its text.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.26 — 2026-10-13

- Installed agents find their own guides and references again. A run now tells the agent where its own folder is, so the documents its instructions point to open instead of failing with "No such file".
- You can attach files in One while an agent is still working; they go along with your next direction.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.25 — 2026-10-13

- When a teammate is waiting for you to sign in somewhere, new work for that teammate that does not need the sign-in now starts on its own instead of waiting behind it. The sign-in wait stays as it was.
- Goal agents report finished or blocked steps, plan changes and measured numbers through checked actions instead of special text lines, so a malformed report is caught and explained right away instead of being silently ignored. Agents also get shorter instructions for it.
- Long One conversations resend less of the same context on every turn, and Gemini API conversations keep a stable start so the provider's cache keeps working.
- Old memory entries that only repeated your earlier requests are no longer offered to agents (they are kept in history, not deleted).
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.24 — 2026-10-13

- Automatic recovery of a failed scheduled task works again. Since 2026-10-11 every recovery attempt was refused inside the app before the AI started and was shown as "did not return a terminal receipt"; recovery runs now hold the task's conversation properly, and a check the app itself refuses keeps its real reason instead of being reported as an unfinished turn.
- Codex and Claude no longer resend the same stable context blocks on every turn of a long conversation.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.23 — 2026-10-13

- When an agent's turn ends without the runtime's completion signal, Agentlas continues once in the same conversation and asks the agent to finish what is left, instead of stopping and waiting for you. The original request is not sent again, so nothing already done is repeated. This works the same for every runtime and does not depend on any runtime's tool names.
- The move of old agent conversations out of your Copilot app now also clears Copilot's own session list (in 1.3.22 the folders moved but the list kept them).
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.22 — 2026-10-13

- Agent conversations that older versions left in your own Codex, Claude and Copilot apps are moved into Agentlas once, shortly after launch, so those apps list only your own sessions. Agentlas can still continue them. A backup of each app's session list is kept in Agentlas's data folder before anything is removed from it.
- When an update could not install on quit, the log now says why.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.21 — 2026-10-13

- Agent conversations stay out of your own apps. Claude Code, Copilot, Kimi and Cursor runs now keep their sessions in Agentlas's own folders (Codex and Antigravity already did), so they no longer appear in your Claude, Copilot or other CLI history, and you stay signed in. Claude runs also stop picking up your personal MCP servers and project history.
- Long conversations no longer grow without end. When a conversation reaches 80% of the model's own context window, the next turn continues in a fresh session from Agentlas's record, for every runtime; API and local models keep a stable start of the conversation so their caches keep working. Codex compacts at the same 80%. None of this shows on screen.
- Agents end each answer with a one-sentence summary only, instead of a larger hidden memory block.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.20 — 2026-10-13

- Agents get far less fixed instruction text. A recreated session no longer re-sends hidden memory envelopes, the app's own continuation prompts, repeated staff guidance or hundreds of old tool lines (one busy room's replay went from 488K to 131K characters). Codex runs no longer list every plugin skill of the account in each request. The interactive surface spec and the chat UI schema are read through a tool only when the agent decides to use them, instead of riding the prompt on keywords. The account-connecting guide is one short paragraph for every tool that needs a saved key. Tool lists the agent already receives are not described again, and a Goal's objective is stated once.
- Agents record learnings, Goal waits and Goal completion with typed tools the app checks, instead of writing text blocks in a taught format. Runtimes that cannot see those tools directly keep the previous format.
- Ordinary turns no longer carry the rule "never repeat an uncertain outside action"; the app's own recovery decides that.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.19 — 2026-10-13

- An agent with a connected ElevenLabs voice engine now actually makes the voice. The saved key is now the stated route: the agent calls the provider from a script that reads the key by name and never shows or writes its value. The always-on instructions are slightly shorter.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.18 — 2026-10-12

- The app no longer decides for itself whether an outside action "may have happened". Agents used to be told not to redo voice, upload or render work that was marked uncertain, and a Goal could stop on that label. Now the agent checks the current state itself and redoes only what has not happened.
- There is no retry count on Goal verification and no per-attempt action limit for AGI. A Goal stops retrying only when two retries in a row call no tool and leave the same criteria failing; AGI then takes it over instead of the Goal ending.
- Native chat components (tables, comparisons, flows, metrics, charts, choices) are now used when the agent decides they help. It reads their format through a read-only tool instead of the app guessing from your words, and the always-on instructions are slightly shorter than before.
- A video linked in chat under a descriptive name opens as a video in the side panel instead of "preview unsupported". The side panel's file tabs no longer show a scrollbar that pushed them up.
- Popups are plain white again, and most small buttons, chips and tabs no longer flash a gray background on hover.
- Includes everything in 1.3.17, which stayed a pre-release: Apple's notarization ticket lookup dropped the connection during its final verification three times. Release verification now retries that lookup for about five minutes.
- Your personal agent (Hope) stays resident until the app quits. The personal One composer matches the reference shape. Local llama-server keeps its prompt cache across small edits, and the auto-selected tool set stays fixed for 60 minutes.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.17 — 2026-10-12

- When a runtime session has to be rebuilt, the previous turns are resent as what was said and done. Each turn's host instructions and the full text of every tool result are no longer replayed. Each tool call is one short line: name, error, files made and a short argument summary. In the twelve largest conversations, the replayed text went from 22.9 million to 1.25 million characters.
- Teammates in a room no longer receive One's identity, your One profile and memory, or the Goal machinery (STORMBREAKER, UltraCode, the Goal completion and wait rules, the plan grammar). They still get what the Goal is for. A plan marker a teammate prints no longer moves the Goal's steps. This is about a quarter of each teammate turn's instructions.
- Restarting the computer no longer starts every agent's conversation over. The app used to tie each agent's stored history to the disk's device number, which macOS can change after a reboot; one reboot made every agent rebuild its history and open new sessions at once. A conversation stored under the old identity is carried over.
- A Cursor, Kimi, Copilot or other ACP conversation whose permission changes reopens the same conversation in the new mode, instead of starting a new one with no history.
- A turn with no recorded work no longer carries an empty recovery packet, and the browser target note is sent once per session instead of every turn.
- A project's instructions no longer include an AGENTS.md from your home folder. Product runs do not carry your personal instructions.
- AGI no longer refuses a step it has already tried. A repeated or failed action is replaced by the next move: the runtime's own tools for a failing Agentlas tool, then another runtime, then the Goal's next work turn. Before, AGI refused 2,376 such actions and the Goal stayed where it was.
- You can add as many sub-goals and strategic goals as you want in the Goal panel; the limits of 12 and 6 are gone. A Goal deadline more than 400 days away is kept; it used to be dropped, so the Goal ran with no deadline.
- A step that failed before it called any tool is no longer recorded as having an uncertain outside effect.
- Opening the history of a conversation that was never stored shows an empty page instead of an error.
- Includes everything in 1.3.16, which was not published: Apple's notarization ticket service dropped the connection while stapling the app itself. The Mac build now retries that step as well.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.16 — 2026-10-12

- When an Agentlas browser or tool keeps failing for a Goal, the Goal no longer waits on it. After the same failure twice in a day, the Goal's turns do those steps with the runtime's own tools: shell commands, direct API calls with your saved keys, local programs and the runtime's own web access. Agentlas records the results. A step that truly needs you (a sign-in, a payment, a consent) is asked once. Before, AGI kept restarting the browser or starting another turn.
- AGI no longer treats a Goal that is waiting for you as failing. While a Goal waits for your answer or a scheduled retry, the app refuses other system turns on purpose; AGI read those refusals as unknown failures and answered each with another turn that was refused the same way. AGI now also reads the real cause behind the app's generic start and runner failures.
- AGI files the same app defect once. It used to file a new report each time it re-described the same problem.
- AGI now knows which step of a Goal is blocked. The marker it read was never written, so its choices ignored which step had failed.
- AGI no longer posts its actions in the room (for example, handing a step to a teammate). Only a question you must answer, or a request to restart the app, appears in the chat; the actions stay on the Goal panel.
- When a step's outside effect is unknown (for example, an upload that returned no answer), the agent checks for itself and does the step again if it is missing, instead of waiting for a reviewer indefinitely.
- A teammate shown as failed because of a run in another room shows the last failure reason in its 1:1 window too.
- The update card's version button no longer crowds its hover background against the text.
- Includes everything in 1.3.15, which was not published: Apple's notarization ticket service dropped the connection while stapling in all four of its signed builds. The Mac build now retries stapling.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.15 — 2026-10-12

- A teammate's or One's runtime session (Codex, Claude Code, Grok, Cursor, Kimi) is no longer reopened when a turn routes other tools or needs other instruction sections. It continues the same session, and changed instructions are delivered to it once. Before, one teammate chat could open five new Codex sessions in a day, each re-sending its whole context uncached.
- The app's own sessions are kept apart from your personal ones: Agentlas sessions on Codex, Grok and Antigravity no longer appear in those apps' history, and AGI judgments no longer fill your Codex app. An existing Agentlas Codex conversation is carried over the next time it continues. Claude Code keeps its sign-in in its config folder, so its Agentlas sessions stay in Agentlas's own working folders instead.
- The AGI monitor no longer treats each cycle of a working Goal as a new blocked state. It asks the model again only when the blocked condition actually changes, or after its backoff: one Goal had made 62 model calls in a day.
- A session also continues across model, permission, folder and language changes.
- Includes everything in 1.3.14, which was not published. Correction to the 1.3.14 notes: 1.3.14 stopped only the per-turn `codex exec` for turns with a one-turn permission such as the browser. It did not stop new sessions for teammates; 1.3.15 does. The app's own one-off judgment calls still each run as a new, short Codex session.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.14 — 2026-10-12

- A Codex turn that carries a browser or another one-turn permission continues the conversation's session through Codex's app-server instead of starting `codex exec` again. In our measurement this sent about 2.3 times less input, nearly all of it read from cache. The process still closes when the turn ends, so the permission never outlives the turn.
- Product Codex runs no longer receive the shell environment from your personal Codex config (`shell_environment_policy.set`, such as database URIs or key files).
- A saved key reaches the commands an agent runs from Codex's own shell. Codex filtered such names out, so voice and other API keys read as unset there.
- OpenAI and OpenRouter API-key conversations keep one cache key, so their repeated turns reach the provider's prompt cache.
- Grok's model list is no longer read by starting a process every few seconds.
- A Codex session that cannot be resumed now says why.
- A Goal whose hidden continuation holds no next run is no longer left waiting with nothing to wake it: the app schedules its next step itself, and the teammate reports that arrived meanwhile are read on that turn.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.13 — 2026-10-12

- A teammate that stops for something only you can do, such as a sign-in or an answer, is no longer reported as still working. One is told once and tells you what to do and where. After an app restart that teammate's session stays open, so its result still reaches One once you have done it.
- A key saved under a slightly different name (ELEVENLABS_1) is now found by every reader: MCP servers, plugin tools, the key-entry window, video engines and media settings, not only the voice check. Tools that read it are no longer skipped as missing a key.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.12 — 2026-10-12

- Paired Mobile can expand tool inputs, results, and observed sources in ordinary, Work, and group conversations. Long retained bodies are read in bounded pages; saved history previews remain identified as previews.
- Tool activity pages are bound to the exact chat and run. Credential values and local paths are redacted, and personal One tool bodies stay on Desktop.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.11 — 2026-10-12

- Claude Code, Grok, Kimi, Cursor, Antigravity and other agent CLIs that go completely silent are ended and retried, as Codex already was. A tool call that never finishes is ended after 90 minutes.
- A message you send to a chat that a crashed earlier session still held is sent once that hold is cleared, instead of waiting two hours and being dropped.
- A relay One wrote to a teammate that could no longer be delivered is closed after its run ends, instead of waiting forever.
- A message you send is no longer held back behind an old, already-closed request of the same chat: it goes out as a new message.
- A voice or media engine whose key is saved under a slightly different name (ELEVENLABS_1) now reads as ready, so agents use it instead of reporting the voice path unavailable.
- Capabilities: Agentlas's own built-in skills and plugins are always on and no longer listed. Items the app cannot switch show a lock with the reason instead of a switch, and Grok and Antigravity source switches now take effect.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.9 — 2026-10-12

- A chat whose turn was cut off by a crash or a forced restart can run again. Before, the app kept refusing every later turn of that chat, and a room's goal could not resume.
- A model turn that prints nothing at all for 20 minutes is ended and retried instead of holding the room for hours. A long command the model started (a video render, for example) is not counted as silence.
- One and Hope running in the background on an Agentlas model can use tools again with full access. Every such call was being refused as "not approved for this run". A refusal now names its reason.
- Answering a question card resumes the follow-up when you open the chat, if it never started. A goal you stopped after answering stays stopped.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.8 — 2026-10-12

- Agentlas model turns record how much of their input was read from the prompt cache, so the run receipt shows cached input instead of reading as uncached.
- With full access, a tool picked for the turn is no longer refused when a stored approval rule cannot be read at that moment.
- The One message box grows upward as a long message wraps onto more lines, up to a limit, then scrolls.
- Answering a question card in a room starts the follow-up turn even while the background service holds One; such a start is retried instead of being refused.
- A saved key whose name differs only by a number or a key word (ELEVENLABS_1 for ELEVENLABS_API_KEY) reaches the tools under the name they read, without asking. The saved key keeps its own name.
- Every model call a turn makes now records how its input is made up (instructions, tools, history, turn context, your message) next to the provider-measured usage, as groundwork for cutting input size; nothing about the request changes.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.7 — 2026-10-12

- One, Hope and teammates working in the background can use the browser and computer use again: every result was being held back because a login check could not load outside the app window.
- A teammate report or room message that arrives while a goal is waiting is kept and handed to the goal's next turn, instead of being dropped.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.6 — 2026-10-12

- Hope and One can change Agentlas settings and features for you even while they work in the background: the request runs in the app window through the same checks as a click, instead of scripting your screen.
- One no longer waits inside a single turn by asking a working teammate for status over and over; it ends its turn and picks the work up when the teammate reports back, which also stops long, expensive turns.
- Your personal Antigravity setup (GEMINI.md rules, skills, plugins, hooks, MCP servers) stays out of product runs; only what you switch on in One comes back, and your sign-in keeps working.
- A message you type in a group room is saved and turned into a goal exactly as you wrote it, and teammates are briefed with your words first; internal staff notes no longer get mixed in.
- No more false failure notes in rooms: a goal check that runs while your own message is being handled waits quietly, and progress notes such as resuming or retrying stay as small quiet lines instead of chat bubbles.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.5 — 2026-10-12

- Pressing the update button answers at once: the sidebar shows the install in progress instead of looking idle while it prepares, and the update check dialog speaks your language and points to the right button.
- Work the app starts on its own in a group room (a teammate hand-off, a follow-up, a scheduled run) appears live in the room and is no longer marked as stopped while it is still working.
- A browser or computer-use call made by a background run no longer comes back as a reconnect error when the login-wall check cannot run; the tool's own result is returned.
- Saving taskforce members and strategy proposals no longer fails when the background service writes at the same moment.
- Your personal Grok and Claude Code setup (rules, skills, memory, personal MCP servers) stays out of product runs; only what you switch on in One comes back.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.4 — 2026-10-12

- Teammates in a group room talk to each other while they work: they hand off, ask, @mention a teammate or reply to a specific message, right in the room. One still runs the room and decides who works next; a message to a teammate who is busy reaches them mid-task, and a message to someone idle goes to One.
- Strategy reflection and other no-tool judgments no longer drop a valid answer when the model sends it before an empty final frame.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.3 — 2026-10-12

- Group rooms are run by One again. Your message goes to One, which sets the goal, plans and hands work to teammates; there are no discussion rounds, no round bar and no "thinking" bubbles. Teammates' hand-offs and reports appear in the room as they happen, without reopening it, and messages sit closer together.
- A message sent in a group room is saved once, even if you press Enter again.
- Capabilities: a window in One and the personal window lists your skills, plugins, hooks, memory and connectors once each, with an on/off switch per item.
- The personal window no longer shows the progress and screen-sharing row; everything is allowed by default.
- Agent management shows errors in plain language, hides hashes and revision IDs, and uses one style of dropdown.
- The taskforce save card keeps its time estimate on one line.
- A model list request refused for account permission is noted once instead of repeating as an error.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.2 — 2026-10-11

- Includes everything planned for 1.3.0 and 1.3.1, which were not published: group rooms discuss, with two or three teammates answering at once, and an update is no longer refused while an AI model is kept warm between messages.
- Whatever you type is taken. A message shows once and runs; if the agent is busy it waits its turn and starts on its own. No red notices, no "reception" cards, and your text never bounces back to the composer. Typing is never overwritten while you write.
- Pressing update always installs and restarts, even while work is running; opening Agentlas during the install no longer cancels it.
- Group rooms: the room plans from your newest message, a "do this every day" request becomes a running Goal, a seat whose agent is gone says so and offers a replacement, and saved keys such as ElevenLabs reach every teammate.
- Agents no longer carry your personal Codex, Claude Code or Cursor memories and skills; each request is much smaller. Instructions for connecting accounts, images and charts load only when a turn needs them, and Agentlas models keep a stable prefix so it can be cached.
- Local models on Ollama get a context window sized to the prompt, so ordinary turns and multi-step tool turns fit.
- A Goal whose earlier step ended with an unknown result continues with a note to check first, instead of retrying forever.
- Setup no longer shows the API-key block on the AI step; keys stay in Settings. Hope's closing questions in the personal window appear as a card.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.1 — 2026-10-11

- "Restart and install" works again while an AI model is kept warm between messages. An idle model session counted as running work, so the update on quit was refused without a word and the button seemed to do nothing.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.3.0 — 2026-10-11

- **Group rooms discuss.** In a room with two or more teammates, a question, a mention or a call for opinions starts a discussion: two or three teammates answer at the same time, each in their own live bubble, then read each other and reply or comment in the next round (up to three). A bar shows the round and who is speaking, with a button to stop. Only the teammates who speak run, each in the session it already has for that room, so a bigger room does not cost more per round. You can turn discussion off per room.
- **One place runs the work.** Hope, One and teammates that run in the background service now behave like work started from the window: a reply you send while one of them is working is queued for it instead of being lost, a conversation keeps its model thread when it moves between the window and the background service, and a send that cannot start says so and keeps your text.
- **Hope can use the screen from the background.** When the app window is open, Hope's background work can operate other apps, limited to that piece of work. When the window is closed or the screen is locked, it says screen control needs the window instead of failing the whole reply. Background work also shows the usual notifications when it finishes or needs you.
- Also in this release: the agent manager deletes from the row and its list can be resized, the screen sharing sheet and other popups are easier to read, Science's product menu shows above the research view, Science capability catalog and source versions, and Hope can find a stored API key under a different name and ask before using it.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.2.98 — 2026-10-11

- Includes everything planned for 1.2.97, which was not published: Hope answers in your language again, and the screen sharing sheet in the personal agent window is written plainly.
- A group room no longer gets stuck when one of its teammates failed an earlier task. Every message in such a room was refused before it started, and the app kept starting recovery turns that made it worse while the room flickered between "working" and "stopped". The automatic team start no longer retries a proposal that can never be confirmed; your text goes back into the message box so you can send it again.
- Hope can operate apps on your computer again from its personal conversation. Since that conversation started running in the background service, any turn that wanted to use the screen failed before starting, and every later message in that conversation failed too.
- The agent manager can delete an agent from its row, the list can be resized, and an agent's memory reads as plain sentences (what it did, what it learned, what changes).
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.2.97 — 2026-10-11

- Hope answers in your language again. Since its personal conversation started running in the background service, it replied in English even when the app was set to Korean.
- The screen sharing sheet in the personal agent window is now written plainly ("화면 보여주기": pick the window Hope may see, what it may do, and for how long). Obvious choices are filled in for you, and the top bar of the window is no longer cramped.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.2.96 — 2026-10-11

- Hope can find a stored API key on its own. When a task needs a key, it looks at the names of your saved keys (never their values). If one matches under a different name, for example ELEVENLABS_1 where ELEVENLABS_API_KEY is expected, it asks you first and renames it when you say yes. It no longer asks you to sign in on a website when an API key would do.
- The environment variables screen marks a saved key that no tool reads and offers to rename it to the name a tool expects.
- A Codex turn that the model service refuses before it starts is no longer treated as maybe-run, so it is retried or handed to another model instead of stopping a scheduled automation.
- In Science, the product menu at the top is no longer hidden under the research view.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.2.95 — 2026-10-11

- Includes everything planned for 1.2.94, which was not published: the connection to the background service comes back on its own, a One message no longer fails right after an earlier one ran in another part of the app, and a scheduled automation no longer fails with "database is locked".
- Messages to Hope in the personal agent window start again. In 1.2.93 a message there was put on hold right after it was sent and never ran, and the window wrongly said the app had stopped.
- Deleting a room now also ends its goal, instead of leaving a paused goal with no room.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.2.94 — 2026-10-11

- If the connection to the background service drops while the app is running, the app now reconnects on its own, instead of failing One messages until it is restarted.
- A One message no longer fails right after an earlier one ran in a different part of the app. A saved follow-up for a conversation that has finished is sent as a new message, and a message whose conversation is still held elsewhere continues in a fresh session.
- A scheduled automation no longer fails with "database is locked" when the background service writes at the same moment it starts.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.2.93 — 2026-10-11

- A One message that takes a while to start no longer breaks the connection to the background service. In 1.2.92 a start that took more than 10 seconds cut that connection, and later One messages failed until the app was restarted.
- A follow-up that cannot be delivered yet is retried less and less often instead of every 3 seconds.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.2.92 — 2026-10-11

- Includes everything planned for 1.2.91, which was not published: One messages start again, a request refused before it started no longer leaves a card that cannot be cleared, and a refusal caused by changed run settings keeps your text.
- Messages to a One room with a goal, including a paused goal, start the room's work again instead of failing on their first turn.
- A direction sent while a room was working, and then left behind when the work was paused or stopped, can be sent again: "Send again" now sends it as a new message.
- The personal agent window no longer shows overlapping buttons at the top right. Security and connection tools moved into the "…" menu. The sidebar can be collapsed, and the window can shrink to phone width.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.2.91 — 2026-10-11

- Messages in One conversations start again. In 1.2.90 they were still refused before starting, for a second reason than in 1.2.89.
- A request that was refused before it started no longer leaves a "checking whether the request was accepted" card that cannot be cleared. Check admission now confirms that nothing ran, and the conversation accepts new messages again.
- A request refused because the conversation's run settings changed while sending now says so and keeps your text so you can send it again.
- The 1.2.89 first-turn fix for goals now applies to Work conversations. In One rooms, a message to a room whose goal is paused or waiting may still fail its first turn; this is a known issue.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.2.90 — 2026-10-11

- Messages in One conversations send again. In 1.2.89 every One message was refused before it started while the background service was running.
- An automatic request that reaches a room while its goal waits for your answer or its scheduled next turn is declined at once with a clear reason, instead of running for a while and then failing.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.2.89 — 2026-10-11

- A new goal, from a goal chip or from a message the app recognizes as ongoing work, starts working on its first turn instead of failing.
- A running conversation no longer shows "stopped" while it is still working, so Stop and new directions stay available during the run.
- A message to a room whose goal is paused resumes that goal reliably instead of failing on its first turn.
- A Hub plugin published after this build is offered to the tool picker again; the bundled catalog no longer crowds it out.
- A coding agent whose model list cannot be read (for example a Copilot account without access) is retried less and less often instead of every minute, and logs the failure once.
- GitHub Copilot CLI starts at the version verified by the bound engine.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.2.86 — 2026-10-11

- The background service starts again. In 1.2.84 it stopped on every start and restarted every few seconds, which took down the Science runtime, local models and the mobile connection.
- Group rooms always include the One Team tools, so a room never runs its goal without its team.
- A continuous goal run wraps up at the next pass boundary after 20 minutes and continues from its checkpoint, so owner directions are not held behind hour-long runs.
- Persistent agent context dispatches read the correct room origin column instead of failing as an unsettled turn.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.2.84 — 2026-10-10

- Keep One supervision and Toolchain use tied to the current task, run, command and authority, including follow-up, Stop and recovery.
- Apply organization document updates against current document and access revisions while retaining original work ownership.
- Retain isolated Codex sessions and queued-turn context so each turn keeps its own tools and state.
- Fix scroll and pointer lag in long rooms: goal cost totals are no longer recomputed from the whole event log on every screen read, and automation and monitor reads use indexed lookups (room open: Main 44% → 5% busy, longest stall 2.5 s → under 0.1 s).
- Start a fresh runtime thread with a short handoff when a room's thread grows too large, and compact ordinary Codex runs earlier.
- Agent Strategy: goals record KPI samples, detect stalls and breakouts with two-window trends, and re-plan strategy within budget and cooldown limits.
- Follow-up cards can be closed or discarded, automatic resend stops when the run is gone, and instructions that fail to start are kept in the conversation.
- Show the default portrait when an agent picture cannot load, and stop development builds from installing login items.
- This release binds Agentlas OS v1.2.61 at dd3cd3ad12a821fe2afe1ba888078459f26fb82e; public runtime asset `hephaestus-runtime-v1.2.61.tar.gz` is pinned at SHA-256 `3cf465a7ee7c57d12443ea222a4f8c5358d56254402b14ec0265a5b5046cc93e`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.2.83 — 2026-10-09

- Open One in its own window and tray, with durable Supervisor work, results, questions, approvals, follow-up and Stop controls.
- Preserve the reading anchor in long and sliding transcripts, restore stream following in short histories, and keep newer follow-up edits when an older action settles.
- Select completed work within checked task, run and receipt identity boundaries, including malformed non-text receipt identifiers.
- Improve native invocation ownership and browser preparation recovery, Intellect labels and isolated plugin materialization; retain the locked UI dependency graph.

This release binds Agentlas OS v1.2.58 at 33c1e1fe1587aa2e5c9725745e312d5b88c26004; public runtime asset `hephaestus-runtime-v1.2.58.tar.gz` is pinned at SHA-256 `49fda64fc20b0a3396b522c23f29a94bcf29f590cf8baaedab8e77d3d84f854a`.

Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.2.82 — 2026-10-08

- Manage each agent’s role, tools, model and approved reusable experience in Agent Workspace. Keep revision and approval authority explicit across Desktop and Mobile.
- Close retired chip creation and upload routes while preserving archived records for read-only history. Keep new Workspace operations within the current capability contract.
- Apply Science Writer review feedback, reopen completed writing tasks when requested, and preserve content across UTF-8 continuation with renderable document math.

This release binds Agentlas OS v1.2.58 at 33c1e1fe1587aa2e5c9725745e312d5b88c26004; public runtime asset `hephaestus-runtime-v1.2.58.tar.gz` is pinned at SHA-256 `49fda64fc20b0a3396b522c23f29a94bcf29f590cf8baaedab8e77d3d84f854a`.

Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.2.81 — 2026-10-08

- Let the configured system AI create a reusable Toolchain from a natural-language capability request. Reuse an existing capability or add a version within its stable identity, with checked typed inputs and outputs.
- Apply generalization to new work. Preserve existing task Graphs, freeze new implementation revisions, and keep concurrent or repeated creation requests within one capability.
- Accept a completed Codex streaming response when its content type is absent, while retaining bounded response, tool-free and completion validation.

This release binds Agentlas OS v1.2.56 at 10dc8acf78f930713dc4d0f3cbca03fc55f56a72; public runtime asset `hephaestus-runtime-v1.2.56.tar.gz` is pinned at SHA-256 `b303969fdda400435450bcd838fad36af95e9446d72fb89743a320620d8c33f6`.

Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.2.80 — 2026-10-08

- Recover interrupted Desktop work under its new Main owner after restart, retaining Stop, pause and uncertain-effect boundaries. Share durable recovery records across Main, Graph, Science and Mobile admission paths.
- Run configured Codex strategy reflection through the host gateway without model tools, validate the completed response before native dispatch, and classify subscription exhaustion for authorized model-pool fallback while preserving the spending preference.
- Park finite Goal work awaiting a scheduled wake and deliver pending owner-question directives in both continuation contexts.
- Accept owner follow-up messages through the current foreground run contract on Desktop and Mobile. Start an empty Desktop composer at one line and expand it with content.
- Keep successive One inputs in a durable outbox, coordinate refreshes, and reduce repeated chat-history database reads. Connect app controls and message actions to their owning views.
- Separate reusable Toolchain assets from individual Graph tasks with stable asset identity, versions, input/output contracts and owned call records. Show reusable assets and call results in the shared controls.
- Pin completed Science Writer and research-state changes: preserve grounded inputs, citation and figure bindings, and captured hypothesis relationships without requiring an active research owner.

This release binds Agentlas OS v1.2.56 at 10dc8acf78f930713dc4d0f3cbca03fc55f56a72; public runtime asset `hephaestus-runtime-v1.2.56.tar.gz` is pinned at SHA-256 `b303969fdda400435450bcd838fad36af95e9446d72fb89743a320620d8c33f6`.

Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

Source and packaging checks do not establish every live research result, provider account or native Windows interaction.

## 1.2.79 — 2026-10-08

- Preserve already-published metadata bytes when retrying an exact stable release. Fresh signed-artifact checks must agree with every non-timestamp field before reuse; source, payload, asset and update-lineage gates remain required.
- Give the final signed publisher a bounded 90-minute window to complete artifact verification, production-feed verification and evidence upload.
- Include the API model discovery, meaningful usage display, subscription-credit preference and first-run role setup improvements from 1.2.78.

This release binds Agentlas OS v1.2.56 at 10dc8acf78f930713dc4d0f3cbca03fc55f56a72; public runtime asset `hephaestus-runtime-v1.2.56.tar.gz` is pinned at SHA-256 `b303969fdda400435450bcd838fad36af95e9446d72fb89743a320620d8c33f6`.

Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

Source and packaging checks do not establish every provider account or native Windows interaction.

## 1.2.78 — 2026-10-07

- Separate API-key connections and model labels from subscription CLI engines. Discover provider catalogs dynamically, including paginated Anthropic and Gemini lists, and preserve manual model IDs when listing is unavailable.
- Connect an API key and choose a model during first-run setup. Seed both Orchestrator and Worker while preserving roles the owner already selected.
- Display only Claude usage windows with known meaning. Show available provider credit information separately without inventing a percentage when the allowance is unknown.
- Add an app preference for starting new subscription CLI runs on credits after observed included-usage exhaustion. API billing and spending in an already-started CLI remain provider-controlled.
- Recognize current AGY model-list formats and Windows installation paths. Check quoted Windows command limits before dispatch and use the existing file bootstrap only where permitted.

This release binds Agentlas OS v1.2.56 at 10dc8acf78f930713dc4d0f3cbca03fc55f56a72; public runtime asset `hephaestus-runtime-v1.2.56.tar.gz` is pinned at SHA-256 `b303969fdda400435450bcd838fad36af95e9446d72fb89743a320620d8c33f6`.

Source readiness does not prove a published installer or installed update; verify those separately.

Source and packaging checks do not establish every provider account or native Windows interaction.

## 1.2.77 — 2026-10-07

- Shared browser preparation keeps active callers when another task stops, and checks their current work before preparing or dispatching browser commands.
- AGI login recovery keeps its original task attached until already-started recovery settles. Direct live-cookie transfer checks task control and consent before further commands, and preserves acknowledged writes and uncertain outcomes.
- Stopping a task preserves previously stored cookies and sign-in sessions. Existing sign-in prompt watchers and maintenance import keep their existing behavior.

This release binds Agentlas OS v1.2.56 at 10dc8acf78f930713dc4d0f3cbca03fc55f56a72; public runtime asset `hephaestus-runtime-v1.2.56.tar.gz` is pinned at SHA-256 `b303969fdda400435450bcd838fad36af95e9446d72fb89743a320620d8c33f6`.

Source readiness does not prove a published installer or installed update; verify those separately.

## 1.2.76 — 2026-10-07

- Finite strategy reviews follow the original AGI decision control and roll back tentative changes when that decision is stopped or replaced.
- Deferred browser recovery retains its original work custody through settlement and checks cancellation at close, send, and owned-process boundaries. Unknown close results remain unknown.
- Graph evaluations preserve typed runtime attempts, failure codes, cache status, and the original shared time budget in run records. Evaluation unavailability remains distinct from result quality.

This release binds Agentlas OS v1.2.56 at 10dc8acf78f930713dc4d0f3cbca03fc55f56a72; public runtime asset `hephaestus-runtime-v1.2.56.tar.gz` is pinned at SHA-256 `b303969fdda400435450bcd838fad36af95e9446d72fb89743a320620d8c33f6`.

Source readiness does not prove a published installer or installed update; verify those separately.

## 1.2.75 — 2026-10-07

- AGI checks the original owner control before later model attempts and deferred actions, including when storing a Stop request fails.
- Owner Stop and monitor replacement revoke the original decision signal. App shutdown waits for pending decision bookkeeping within the existing deadline, while late observed usage and accepted work records remain available.
- Codex one-shot calls reject cancellation after preparation before creating a process, and omit prompt input if an attempt callback stops an already created child. Existing child termination and usage settlement stay in place.

This release binds Agentlas OS v1.2.56 at 10dc8acf78f930713dc4d0f3cbca03fc55f56a72; public runtime asset `hephaestus-runtime-v1.2.56.tar.gz` is pinned at SHA-256 `b303969fdda400435450bcd838fad36af95e9446d72fb89743a320620d8c33f6`.

Source readiness does not prove a published installer or installed update; verify those separately.

## 1.2.74 — 2026-10-07

- Graph creation and automatic repair use configured Worker models with exact API, AGY, Claude Code and Codex runtime selections. Cancellation, deadlines and graph edits invalidate an older proposal before it can be saved.
- An unavailable pinned model can continue on configured Worker models, including another model from the same provider. A failed invocation changes models only with an original execution record that permits another attempt; observed tools, output and uncertain effects remain available for review.
- Graph supervisors validate proposals against the graph version they inspected. Saving a checked definition and verifying a real execution remain separate results.
- Goal rest records its actual next wake and resumes through the existing scheduler. Within the original deadline, a Goal can reorder existing steps and revise an already attached automation as one checked local change before resting. User Stop and newer plan edits retain control.

This release binds Agentlas OS v1.2.56 at 10dc8acf78f930713dc4d0f3cbca03fc55f56a72; public runtime asset `hephaestus-runtime-v1.2.56.tar.gz` is pinned at SHA-256 `b303969fdda400435450bcd838fad36af95e9446d72fb89743a320620d8c33f6`.

Source readiness does not prove a published installer or installed update; verify those separately.

## 1.2.73 — 2026-10-07

- Graph toolbar buttons and the action menu receive mouse clicks inside the draggable window header. Editing, connections, refresh and details remain available through their existing controls.

This release binds Agentlas OS v1.2.56 at 10dc8acf78f930713dc4d0f3cbca03fc55f56a72; public runtime asset `hephaestus-runtime-v1.2.56.tar.gz` is pinned at SHA-256 `b303969fdda400435450bcd838fad36af95e9446d72fb89743a320620d8c33f6`.

Source readiness does not prove a published installer or installed update; verify those separately.

## 1.2.72 — 2026-10-07

- One preserves your reading position while replies and saved results update. A delayed scroll no longer overrides a gesture made in the same frame, and a running reply stays attached until its exact run has a final record.
- Graphs put the canvas and visual controls first, with progress, history, conversation, and advanced actions available when opened. Finishing the steps without meeting the result criteria appears as a result to review, rather than an execution error.
- An unavailable credential store for an optional, unrelated tool no longer prevents other tools from preparing. Tools required for the chosen work still report their actual connection failure.
- Claude usage shows recognized subscription windows and extra usage. Unidentified provider buckets no longer appear as a quota or block model selection.
- Invalid model settings refused before a new run is reserved keep the draft and explain the refusal. Runs with an uncertain acknowledgement continue to wait for their actual record.
- Goal plan updates use the same work-readiness calculation in scheduling and the UI, and late decisions cannot overwrite a changed plan or user control.

This release binds Agentlas OS v1.2.56 at 10dc8acf78f930713dc4d0f3cbca03fc55f56a72; public runtime asset `hephaestus-runtime-v1.2.56.tar.gz` is pinned at SHA-256 `b303969fdda400435450bcd838fad36af95e9446d72fb89743a320620d8c33f6`.

Source readiness does not prove a published installer or installed update; verify those separately.

## 1.2.71 — 2026-10-06

- One teammates' delegated work stays in the original group room. Their own characters identify observed progress and results, their questions can be answered there, and internal work conversations stay out of the conversation list.
- A Goal's planned daily activity no longer blocks unfinished work just because earlier assignments used its planned pace. The plan summary also keeps unfinished work distinct from completed work.
- Codex runs read your account's model list again when choosing a reasoning effort, and the model picker no longer reports a false "0 models" when Codex refreshes its model list at the same moment.
- The common run list preserves the status of a Science research session, so a paused session appears paused instead of queued.
- Claude limit errors retain the provider's detailed explanation and reset hint when the final response contains more detail than the initial limit event.

This release binds Agentlas OS v1.2.56 at 10dc8acf78f930713dc4d0f3cbca03fc55f56a72; public runtime asset `hephaestus-runtime-v1.2.56.tar.gz` is pinned at SHA-256 `b303969fdda400435450bcd838fad36af95e9446d72fb89743a320620d8c33f6`.

Source readiness does not prove a published installer or installed update; verify those separately.

## 1.2.70 — 2026-10-06

- A Goal whose last run ended because it had nothing left it could do now waits longer before it is looked at again (30 seconds, then 1, 2, 4 minutes and so on, up to 6 hours) instead of being woken every couple of minutes. Talking to it, or using a Goal control, starts it right away.

This release binds Agentlas OS v1.2.56 at 10dc8acf78f930713dc4d0f3cbca03fc55f56a72; public runtime asset `hephaestus-runtime-v1.2.56.tar.gz` is pinned at SHA-256 `b303969fdda400435450bcd838fad36af95e9446d72fb89743a320620d8c33f6`.

Source readiness does not prove a published installer or installed update; verify those separately.

## 1.2.69 — 2026-10-06

- A room's Goal no longer spins on passes that do nothing. When the Goal is not reached but two passes in a row make no tool call (for example "the remaining check cannot be assigned"), the run ends and the Goal is looked at again on its normal schedule instead of every 25 seconds.
- Agents no longer follow your personal Claude instructions file either. Product runs still use your Claude sign-in, settings, plugins and hooks, and a project's own CLAUDE.md still applies.
- Packaged runtime paths stay portable, and native rebuild outputs are left out of the app.

This release binds Agentlas OS v1.2.56 at 10dc8acf78f930713dc4d0f3cbca03fc55f56a72; public runtime asset `hephaestus-runtime-v1.2.56.tar.gz` is pinned at SHA-256 `b303969fdda400435450bcd838fad36af95e9446d72fb89743a320620d8c33f6`.

Source readiness does not prove a published installer or installed update; verify those separately.

## 1.2.68 — 2026-10-06

- A paused room also stops the scheduled graphs it created. Each skipped slot is recorded and the schedule moves on, so nothing keeps drafting while the room is on hold.
- Agents no longer follow your personal Codex instructions file. Product runs still use your Codex sign-in, settings, plugins and history, but the coding rules you wrote for your own sessions no longer steer room and team agents.
- After onboarding, the orchestrator and worker start on the AI you connected there. With no CLI connected and an Agentlas plan, both use Agentlas. A role you choose yourself is never overwritten.
- Uploading an agent removes paths that only exist on your computer (home folders, external drives, temporary folders) and keeps the rest of the text.
- The experience map no longer grows with the square of the promotions. Earlier releases link only the items they added, so an agent's experience index shrinks (about 96% fewer release links on a long-used agent) and refreshes faster.
- A Goal whose chat you deleted is closed instead of being retried for hours.
- AGI reads exactly the attempts it asks about, and defect reports show when they were fixed and by which change.
- Phones register for message notifications per paired device.

This release binds Agentlas OS v1.2.56 at 10dc8acf78f930713dc4d0f3cbca03fc55f56a72; public runtime asset `hephaestus-runtime-v1.2.56.tar.gz` is pinned at SHA-256 `b303969fdda400435450bcd838fad36af95e9446d72fb89743a320620d8c33f6`.

Source readiness does not prove a published installer or installed update; verify those separately.

## 1.2.67 — 2026-10-06

- Agents can upload images and files of several megabytes in the in-app browser again (up to the browser tool's 50 MB). A larger upload used to cut the browser connection, and every later browser step in that turn failed.

This release binds Agentlas OS v1.2.55 at 80d400b784a49a0ce6369addc8d4b8f62fe238c4; public runtime asset `hephaestus-runtime-v1.2.55.tar.gz` is pinned at SHA-256 `bfa861082c160739cd3e32884a67d3ef9c8af92e5d889ecd96682082072ae775`.

Source readiness does not prove a published installer or installed update; verify those separately.

## 1.2.66 — 2026-10-06

- You can attach photos and files to your personal One, from Desktop and from the phone.
- Your personal One's reply indicators stay right after a run is recovered.
- The personal One's left menu starts with "Back to One" (it was "Sessions and One features").
- AGI no longer keeps proposing a work turn for a Goal that is waiting on a scheduled check, which the app could only refuse and then reported as a defect.
- When the phone's connection drops, the app logs it once instead of once per queued message.
- The computer-use app inspector says which depth and node limits it accepts when it refuses a request.

This release binds Agentlas OS v1.2.55 at 80d400b784a49a0ce6369addc8d4b8f62fe238c4; public runtime asset `hephaestus-runtime-v1.2.55.tar.gz` is pinned at SHA-256 `bfa861082c160739cd3e32884a67d3ef9c8af92e5d889ecd96682082072ae775`.

Source readiness does not prove a published installer or installed update; verify those separately.

## 1.2.65 — 2026-10-06

- A long Goal that keeps opening browser tabs no longer stops when all 8 are in use: when it needs a new tab it closes its own least recently used one. The tab it works in, the tab you are looking at and other tasks' tabs stay.
- A Goal paused by its budget stays paused quietly. The app no longer keeps trying to unblock it as a payment problem or files repeated defect reports about it.
- Opening the phone no longer sends a burst of Science status calls at once; at most four go out together, and a project that answers late keeps its last known state.

This release binds Agentlas OS v1.2.55 at 80d400b784a49a0ce6369addc8d4b8f62fe238c4; public runtime asset `hephaestus-runtime-v1.2.55.tar.gz` is pinned at SHA-256 `bfa861082c160739cd3e32884a67d3ef9c8af92e5d889ecd96682082072ae775`.

Source readiness does not prove a published installer or installed update; verify those separately.

## 1.2.64 — 2026-10-06

- Agents using the browser and computer-use script tool no longer get "Value is not JSON serializable." when their code does not end with `return`; such a call now answers null, and the tool tells agents to `return` the value they want (for example `return await cua.getState()`).

This release binds Agentlas OS v1.2.55 at 80d400b784a49a0ce6369addc8d4b8f62fe238c4; public runtime asset `hephaestus-runtime-v1.2.55.tar.gz` is pinned at SHA-256 `bfa861082c160739cd3e32884a67d3ef9c8af92e5d889ecd96682082072ae775`.

Source readiness does not prove a published installer or installed update; verify those separately.

## 1.2.63 — 2026-10-06

- One in a group room can use its team, graph and Toolchain tools again. Since 1.2.61 a room's tool list was longer than the tool server allowed, so every one of those calls failed with "One team capability is invalid."
- An unexpected error inside the app is written to the log instead of opening an error window. That window stopped the whole app, including its own quit and any update waiting to install, until someone clicked OK; overnight on 2026-10-05 it held an update quit for minutes with nobody at the Mac.

This release binds Agentlas OS v1.2.55 at 80d400b784a49a0ce6369addc8d4b8f62fe238c4; public runtime asset `hephaestus-runtime-v1.2.55.tar.gz` is pinned at SHA-256 `bfa861082c160739cd3e32884a67d3ef9c8af92e5d889ecd96682082072ae775`.

Source readiness does not prove a published installer or installed update; verify those separately.

## 1.2.62 — 2026-10-05

- The app no longer freezes for a second or more right after a turn that saves new experience. Saving an experience used to rewrite the agent's whole experience map; it now writes only the entries that changed.
- Agents writing posts, reports or notes, or browsing, are no longer told to use the code map tools, which refused them; those refusals, and the git commands run to feed them in folders that are not repositories, were most of the failed tool calls in a day (Agentlas OS v1.2.55).
- A verification step no longer gives up halfway through its time: a judgment's first model was stopped at half its budget to leave room for another model, which a timed-out judgment never hands over to.
- The phone's view of your personal One shows Science projects again when there are many of them: the projects are checked side by side, and a project that answers late keeps its last known state.
- Quitting the app stops its background timers before the database closes, so a quit no longer logs database errors.
- The Science header shows only the mode menu, without the tagline and status words.

This release binds Agentlas OS v1.2.55 at 80d400b784a49a0ce6369addc8d4b8f62fe238c4; public runtime asset `hephaestus-runtime-v1.2.55.tar.gz` is pinned at SHA-256 `bfa861082c160739cd3e32884a67d3ef9c8af92e5d889ecd96682082072ae775`.

Source readiness does not prove a published installer or installed update; verify those separately.

## 1.2.61 — 2026-10-05

- Messages you send to your personal One from the phone reach it again; they had stopped at "접수 확인 중" because Desktop refused a field the newer phone app sends with them.
- After a restart under heavy load (an OS update, for example), the phone connection starts again on its own if it could not start the first time, instead of waiting for "연결 다시 열기" in Settings.
- A turn's thoughts and tool steps stay folded by default, also while it runs; the line at the top still says what is happening, and the arrow opens the steps.
- One in a group room no longer sees the tools that only work in your personal One conversation, so it stops trying them.
- When a Goal seems stuck, the app's diagnosis names what actually failed instead of an older uncertain step.
- The background service can run a long command as a background task with a short id, keep its output, and tell when it ends.

This release binds Agentlas OS v1.2.54 at dfbb43695990791a9d147b80648d57d2739a7c48; public runtime asset `hephaestus-runtime-v1.2.54.tar.gz` is pinned at SHA-256 `1f85cffee86c91835ba4ffa8db69513adc348db1e9a4d75ce4065020f5ce85c2`.

Source readiness does not prove a published installer or installed update; verify those separately.

## 1.2.60 — 2026-10-05

- What you write to a room while its Goal is working reaches that Goal at the next step instead of waiting for the whole run, and it stays visible in the room when you come back from another room.
- Rooms no longer show the raw "Memory Events" block at the end of a Goal's intermediate replies, and what those replies learned is kept in memory.
- A Toolchain step that says it only reads but uses a tool that can change things is refused when the Toolchain is saved, with what to use instead, rather than failing on every run.
- The Goal check reads a page search the same way on every runtime.
- A room no longer fails every minute after an earlier reply left its Codex conversation open: the app waits for that conversation to be released before the next step continues it.
- A Goal whose steps keep failing waits longer between attempts (30 seconds, then 1, 2, 4 minutes and so on, up to 6 hours) instead of retrying every minute; a step that succeeds brings it back to its normal pace.
- When you press Stop or pause a Goal while your next directions are waiting, what you wrote goes back into the message box instead of disappearing. The waiting list shows only what you wrote, and removing an item removes the one you picked.
- A Toolchain step that an earlier version marked done without its result runs again, instead of the next step failing on every retry.

This release binds Agentlas OS v1.2.54 at dfbb43695990791a9d147b80648d57d2739a7c48; public runtime asset `hephaestus-runtime-v1.2.54.tar.gz` is pinned at SHA-256 `1f85cffee86c91835ba4ffa8db69513adc348db1e9a4d75ce4065020f5ce85c2`.

Source readiness does not prove a published installer or installed update; verify those separately.

## 1.2.59 — 2026-10-05

- A sign-in page or a site's human check (such as "I'm not a robot") is noticed whatever runs the conversation: Claude, Codex, Antigravity, Grok, Kimi, Cursor, an API key or a local model. The browser comes to the front and One tells you which conversation needs you. In 1.2.58 only conversations run by Codex reached One this way.
- Science: prior work is read from free sources first, with OpenAlex last and a pause after a long rate limit; each paper's text is fetched through one ladder of sources, and missing abstracts are filled from free sources. Scans whose text layer is broken are refused instead of quoted, hypothesis results show the passages they rely on, and a large read of stored data returns its first page.

This release binds Agentlas OS v1.2.54 at dfbb43695990791a9d147b80648d57d2739a7c48; public runtime asset `hephaestus-runtime-v1.2.54.tar.gz` is pinned at SHA-256 `1f85cffee86c91835ba4ffa8db69513adc348db1e9a4d75ce4065020f5ce85c2`.

Source readiness does not prove a published installer or installed update; verify those separately.

## 1.2.58 — 2026-10-05

- Hand work to your personal One the way you would to an assistant. One delegates to Work sessions and teammates with full access, checks what comes back against your request, sends one follow-up when something is missing, and tells you the result.
- Your personal One works with full access and Computer Use on your Mac, so it can operate any app, file, setting or website for you, through the screen when there is no other way. If macOS has not yet allowed Agentlas Accessibility or Screen Recording, One asks you to.
- One can post into any Agentlas conversation, including the Science thread you name, and starts Science studies in an existing conversation.
- What the app cannot get past on its own in another room (a browser that is really unavailable, a sign-in or human check only you can pass, a Goal found stuck) is told to you by One, not only left as a card in that room.
- When One leaves you a message, the Agentlas phone app can show it in the notification bar, with a switch in its notification settings (phone app 1.1.41 build 101 or later).
- One speaks first when it matters. Ask it to check something every few minutes or daily, and it runs the check on its own and reports. A check with nothing worth telling stays silent. One also tells you when work it delegated is waiting for your answer.
- Ask One to change a setting or use a feature of the app, and it does it the way your own click would: settings, automations, agents, projects, memory, models, and Science when it is installed. Deleting, installing, publishing, sending and answering happen only when you asked in your own message; approvals, keys, sign-in and payment stay with you.
- Toolchains look like apps: each has its own icon, drawn once by your image model when it becomes a tool, and opening one shows in a few lines how it came to be: who made it, how often it ran, when it became a tool, and who called it since.
- One's memories are titled with the line its curator wrote for them, instead of the raw request.
- Resuming a long Codex conversation no longer times out when its history holds certain line-separator characters (copied from web pages such as Threads); those replies and updates were being dropped.
- A Goal keeps its scheduled wait when a new message's start fails before any model runs, instead of sitting idle until the app restarts.
- Browser approvals reach the phone in the conversation that asked, so they can be answered there.
- A Goal no longer stops on an interrupted outside action whose result is unknown. Every turn now starts with what the previous turn in its conversation did and how it ended, and checks the current state itself before repeating an action; the separate read-only checks and owner acknowledgments are gone.
- An automation step whose earlier outside action has an unknown result runs with a note about it, instead of holding the automation.
- An error from an in-app page tool goes back to the agent to try another way, instead of stopping with a card for you.
- Run delegated Work while the background service holds the database, so a hand-off never waits in a queue.
- Record live tool approvals durably, so a reconnecting phone or a restarted app reads the real decision. A direction sent to running work now shows when the next run applied it.
- Read Codex usage correctly and keep working on the same provider's credits when the subscription window runs out; monthly and spending caps still stop it.
- Stop asking for payment approval on analytics labels such as "Subscribers gained", and stop the staff edit sheet from reopening by itself.
- A searchable replacement-agent picker, a memory map with kind filters, no focus ring on text fields, and a cleaner personal One screen without internal states or activity logs.
- Science 0.1.62: prior work is gathered by following citations outward from the closest papers and kept as a map of what each paper found, and it is offered again when a hypothesis is written. Every default paper follows one house style (title 20 pt, headings 14 pt, body 12 pt at 160% line spacing, tables 11 pt, notes 9 pt, significance stars, three decimals) and can also be written as 한글 (HWPX) with inline equations. Paper typography is restored in the printed PDF, and tool bookkeeping left in the text is flagged.
- Keep Codex's bundled computer use closed unless the run chose Computer Use.
- The phone opens your personal One on the selected computer.

This release binds Agentlas OS v1.2.54 at dfbb43695990791a9d147b80648d57d2739a7c48; public runtime asset `hephaestus-runtime-v1.2.54.tar.gz` is pinned at SHA-256 `1f85cffee86c91835ba4ffa8db69513adc348db1e9a4d75ce4065020f5ce85c2`.

Source readiness does not prove a published installer or installed update; verify those separately.

## 1.2.57 — 2026-10-03

- Schedule independent OS update preparation after the product document loads, keeping required startup integrity and execution checks.
- Recheck durable per-chat tool approval rules for later requests, and require a new approval after revocation when no separate session permission applies.
- Preserve new One and Work instructions in the existing execution queue instead of automatically interrupting current work.
- Fit composer controls into narrow layouts and refresh experience relations once after each promotion batch.
- Avoid runtime discovery when the configured judgment pool already establishes a conclusive unavailable or unsupported refusal.
- Include the live task-record improvements from 1.2.56.

This release binds Agentlas OS v1.2.54 at dfbb43695990791a9d147b80648d57d2739a7c48; public runtime asset `hephaestus-runtime-v1.2.54.tar.gz` is pinned at SHA-256 `1f85cffee86c91835ba4ffa8db69513adc348db1e9a4d75ce4065020f5ce85c2`. Source readiness does not prove a public installer or installed update; verify the Releases page and installed version separately.

## 1.2.56 — 2026-10-03

- Avoid storing live text, usage, and reasoning deltas as separate task steps. Keep live activity delivery and durable phase transitions, tool results, and completion records.
- Include the startup and connection-readiness improvements from 1.2.55.
- Bind Agentlas OS v1.2.54 at dfbb43695990791a9d147b80648d57d2739a7c48; public runtime asset `hephaestus-runtime-v1.2.54.tar.gz` is pinned at SHA-256 `1f85cffee86c91835ba4ffa8db69513adc348db1e9a4d75ce4065020f5ce85c2`.

Source readiness does not prove a published installer or installed update; verify those separately.

## 1.2.55 — 2026-10-03

- Open the Work dashboard in the first document so startup does not leave the page body empty while another navigation waits.
- Share concurrent background-service preparation for the same installation and authority. Allow a fresh retry after preparation fails, with the failing phase recorded in diagnostics.
- Display CLI and API connections while local-model preparation is pending. Keep the selected local model visible and preserve full readiness checks before execution.
- Remove obsolete recovery copies after a verified update while retaining recovery protection for pending installations.
- Bind Agentlas OS v1.2.54 at dfbb43695990791a9d147b80648d57d2739a7c48; public runtime asset `hephaestus-runtime-v1.2.54.tar.gz` is pinned at SHA-256 `1f85cffee86c91835ba4ffa8db69513adc348db1e9a4d75ce4065020f5ce85c2`.

Source readiness does not prove a published installer or installed update; verify those separately.

## 1.2.54 — 2026-10-03

- Keep authorized Goal work and independent graph branches moving while result verification runs in the background. Preserve uncertain external-action records, observation retry limits, and explicit Stop and Cancel.
- Let One inspect, revise, and run versioned automation graphs through typed MCP commands with validated inputs and request identities. Predefined tool steps run directly; reasoning steps use a model.
- Settle active automation and underlying provider work before an update installs, and defer installation when that work cannot settle in time.
- Preserve completion receipts across transient database contention and keep database backup retention bounded with recovery protection.
- Bind Agentlas OS v1.2.54 at dfbb43695990791a9d147b80648d57d2739a7c48; public runtime asset `hephaestus-runtime-v1.2.54.tar.gz` is pinned at SHA-256 `1f85cffee86c91835ba4ffa8db69513adc348db1e9a4d75ce4065020f5ce85c2`.

Source readiness does not prove a published installer or installed update; verify those separately.

## 1.2.53 — 2026-10-02

- Improve Agentlas Browser recovery, isolated browser connections, vault autofill, and file uploads. Keep Chrome sign-in imports available, including Google and YouTube.
- Resume Goals after approval, improve recovery after a checked external result, improve automation handling, and record YouTube upload receipts.
- Give resumed Goal runs the latest plan, preserve acknowledged native conversation context, and reduce database work when updating conversation activity.
- Prevent repeated bug-report sends, keep the report receipt on reopen, and show retry reasons.
- Improve AI connection onboarding, official CLI installation, and authentication status. Enable approved MCP tools in the API provider tool loop, with the same catalog restrictions used by hosted runs.
- Improve team indicators and navigation, and conversation chart, HTML, workbook, and file panels.
- Stop the background service and owned child processes on a full quit; show a tray indicator when work continues in the background and exit when that work finishes.
- Pair Science 0.1.61 with Research Director 1.27.0, with citation, DOCX math, claim-context, referee runtime checks, and recovery improvements.
- Update Electron to 43.7.6 and the bundled Node runtime to 24.21.0 with npm 11.20.0 and patched dependencies. Remove nonruntime verification and demonstration files from installers.
- Keep Agentlas OS v1.2.51 pinned at `4ca8fd28d5ad9a92cbe33b39d05bcff8febe7448`; its runtime asset remains `hephaestus-runtime-v1.2.51.tar.gz` (SHA-256 `0f95c8844fd9793285ac41031eea1ed4f98dba3a10707918f7cdcd74230bc1f3`).

Source readiness does not prove a published installer or installed update; verify those separately.

## 1.2.51 — 2026-09-29

- **Pinned runtime** — Agentlas OS v1.2.51 at `4ca8fd28d5ad9a92cbe33b39d05bcff8febe7448`; public asset `hephaestus-runtime-v1.2.51.tar.gz` has SHA-256 `0f95c8844fd9793285ac41031eea1ed4f98dba3a10707918f7cdcd74230bc1f3`.
- Source readiness does not prove a published installer or an installed update; verify those separately.

- Science works again in the installed app. Since 1.2.4x the background service could not load
  Science, so Science never started and its requests timed out. The service now starts Science
  normally, and if it ever refuses again the app log names the cause.
- One Team: a teammate you dispatch now runs with your permission instead of read-only, so it can
  write what you can.
- AGI delegation notices name the teammate instead of an internal member id.
- A question from a running agent now appears only in its own chat; elsewhere it is counted in the
  "waiting" badge, and it no longer shows up off to the left on Settings.
- Goal and teammate runs always get the Agentlas browser. They no longer fall back to an outside
  Playwright server from your Codex settings or ask for approval on every page, and the optional
  tool check never holds a run up.

## 1.2.50 — 2026-09-29

- **Pinned runtime** — Agentlas OS v1.2.51 at `4ca8fd28d5ad9a92cbe33b39d05bcff8febe7448`; public asset `hephaestus-runtime-v1.2.51.tar.gz` has SHA-256 `0f95c8844fd9793285ac41031eea1ed4f98dba3a10707918f7cdcd74230bc1f3`.
- Source readiness does not prove a published installer or an installed update; verify those separately.

- Goals have their own panel: a Goal tab in the right panel of One and Work shows the goal,
  its plan and its progress, and editing the goal chip opens it. A chat no longer loses its
  live Goal: a hard stop keeps the binding, a new turn rebinds a blocked Goal, and startup
  repairs chats that had come loose. Goal plan text follows your app language.
- Updating while work runs now asks first, pauses the work for the update, and continues it
  once after the restart. Stop on a Goal turn pauses the Goal instead of ending it.
- AGI watches every Goal. When a Goal is blocked it reads the run records, then tries a fix
  itself — creating or inviting a teammate, switching model, re-planning, retrying another path
  or recovering a login — before asking you, and only asks for what only you can do. It no
  longer spends tokens re-checking Goals that are waiting for you. Its token limits are in the
  AGI popover. A "결함 보고" (report a defect) chip shows exactly what will be sent and sends
  only when you press it.
- Chats with automations show what the automation is doing while it runs and a summary of what
  it did, and the right panel has an Automations tab. A run that changed nothing outside stays
  in that tab as "no change" instead of adding a chat line. Failure reports read as sentences
  in your language.
- Status notes the app writes into a chat are folded into one quiet line per turn.
- Charts and HTML visuals render inside the conversation, in a Claude-style chart design. A new
  Artifacts tab in the right panel collects them with files and documents, and spreadsheets open
  in a data view with sorting, filtering and quick charts.
- The Agentlas browser can do what a person does in Chrome: pick files and upload from the run's
  own folders, answer page dialogs, follow popups and keep downloads. Agents close the tabs they
  open, the tab limit no longer strands a run, and cleanup leaves a browser in use alone.
- A login wall is recovered by re-importing that site's login into the browser the agent is
  actually using; you are asked only if Chrome is signed out too.
- Runtime fixes: Codex and Claude helper-agent text, errors and usage no longer leak into or fail
  the parent answer; Stop withdraws pending approvals and ends Claude turns cleanly; a continued
  turn after a permission approval keeps your language; long tool calls through the bridge are no
  longer cut every five and a half minutes; team turns no longer fail when the planner omits
  workspace access.
- Goal retries settle correctly: read-only turns are no longer treated as interrupted attempts,
  owner turns are not flipped to blocked by a scheduled retry, and "not done" notices no longer
  promise another try.
- The session list keeps the most recently active conversation on top, and a message you just
  sent is no longer buried under old work blocks. One and Work composer menus are more compact.
- The phone app can control goals and AGI, page back through chat history, and answer One
  decisions with exact choices.
- Agent Hub profile and Science views stay in place when the window is zoomed. Packages no longer
  ship dependency test suites.

## 1.2.49 — 2026-09-28

- **Pinned runtime** — Agentlas OS v1.2.51 at `4ca8fd28d5ad9a92cbe33b39d05bcff8febe7448`; public asset `hephaestus-runtime-v1.2.51.tar.gz` has SHA-256 `0f95c8844fd9793285ac41031eea1ed4f98dba3a10707918f7cdcd74230bc1f3`.
- Source readiness does not prove a published installer or an installed update; verify those separately.

- The side-panel browser stays in place when the app window is zoomed in or out: closing the
  browser's ⋮ menu no longer moves the page over the chat and the address bar.

## 1.2.48 — 2026-09-28

- **Pinned runtime** — Agentlas OS v1.2.51 at `4ca8fd28d5ad9a92cbe33b39d05bcff8febe7448`; public asset `hephaestus-runtime-v1.2.51.tar.gz` has SHA-256 `0f95c8844fd9793285ac41031eea1ed4f98dba3a10707918f7cdcd74230bc1f3`.
- Source readiness does not prove a published installer or an installed update; verify those separately.

- Science service updated to 0.1.36: Science tools no longer risk failing together from an
  oversized launch environment, drafting continues the same manuscript, and loop turns start
  writing sooner.
- A finished run no longer appears inside another chat you switched to.
- Goal chats scroll smoothly: past messages are not re-rendered on every update, and a run
  ending or streaming no longer pulls you away from where you were reading.
- Goals no longer stop with "could not verify" after an interrupted turn that only looked
  things up; the app settles it from its own record and continues.
- A refused short recheck no longer says the Goal is finishing; it says what it was waiting
  for and continues next cycle, and sub-minute rechecks are accepted at one minute.

## 1.2.47 — 2026-09-28

- **Pinned runtime** — Agentlas OS v1.2.51 at `4ca8fd28d5ad9a92cbe33b39d05bcff8febe7448`; public asset `hephaestus-runtime-v1.2.51.tar.gz` has SHA-256 `0f95c8844fd9793285ac41031eea1ed4f98dba3a10707918f7cdcd74230bc1f3`.
- Source readiness does not prove a published installer or an installed update; verify those separately.

- Stops unexpected sign-outs: browser automations no longer re-import your everyday Chrome
  logins on every run. The automatic refresh follows its 3-day schedule and never overwrites a
  newer login the Agentlas browser already has.
- Agents close the browser tabs they open when their work ends, and a full tab limit frees an
  unused agent tab instead of refusing; if every tab is in use it says what to do.
- The small running dot on session rows disappears as soon as a run ends.

## 1.2.46 — 2026-09-28

- **Pinned runtime** — Agentlas OS v1.2.51 at `4ca8fd28d5ad9a92cbe33b39d05bcff8febe7448`; public asset `hephaestus-runtime-v1.2.51.tar.gz` has SHA-256 `0f95c8844fd9793285ac41031eea1ed4f98dba3a10707918f7cdcd74230bc1f3`.
- Source readiness does not prove a published installer or an installed update; verify those separately.

- Question cards in One and Work always show Submit, Skip and an "Other" answer field; the card
  closes the moment you press and your answer appears right away. A host note under a question
  no longer makes the question expire, and Skip now actually answers the agent.
- One can create a new teammate and invite it into a group chat by itself.
- Running conversations and group chats show a small comet circling their border, including a
  Goal waiting for its next turn; it stops as soon as the run or Goal ends.
- Goals no longer wake every 10 minutes when only you can unblock them: they tell you once in
  the Goal chat and wait for your reply. Completed, out-of-budget and stalled Goals stop, and a
  failed run backs off for two hours.
- A message sent with a file or folder no longer appears twice, and the internal file marker is
  never shown.
- An answer already saved in a Goal is no longer saved again as an interrupted answer after a
  new instruction, and helper-agent text no longer leaks into One's reply.
- Pasted images and files are attached once, not twice.
- Codex team planning no longer fails at the start with an output schema error.
- Unrelated plugins are no longer attached to requests because of Goal checklist wording.
- First-run setup sits in the middle of the window with a single-line input border, and the
  plan card shows each plan's agent mail allowance.

## 1.2.45 — 2026-09-27

- **Pinned runtime** — Agentlas OS v1.2.51 at `4ca8fd28d5ad9a92cbe33b39d05bcff8febe7448`; public asset `hephaestus-runtime-v1.2.51.tar.gz` has SHA-256 `0f95c8844fd9793285ac41031eea1ed4f98dba3a10707918f7cdcd74230bc1f3`.
- Source readiness does not prove a published installer or an installed update; verify those separately.

- Faster start: the app no longer re-checks unchanged data on every launch, and the macOS
  app seal check is reused for the same installed bundle, so the window opens in about 1
  second instead of about 7. The first launch after an update still runs the full check once.
- Background retry storms stopped: a refused phone-link sign-in or an unreadable keychain no
  longer retries every few seconds; retries back off and resume when the sign-in changes.
- Stalls fixed: automations cut by an update restart resume, results are no longer lost while
  the app quits, a Goal whose time budget ran out is not "resumed" into an instant stop, and
  memory translation, stale queued jobs and old Goals with no runs no longer wait forever.
- A new-mail draft can be reopened in full and edited on the phone, and a refused send tells
  the phone when it can try again.
- Mail dead ends fixed: one server error no longer hides the Mail tab until restart, a
  conversation deleted on another device closes, a failed open offers back and retry, and
  links in HTML mail open in your browser.
- One shows the answer as it streams even when a request is admitted slowly, and the answer to
  a direction you add mid-run now appears on screen.
- When Science cannot open, it says why and what to do instead of showing a bare code.

## 1.2.44 — 2026-09-26

- **Pinned runtime** — Agentlas OS v1.2.51 at `4ca8fd28d5ad9a92cbe33b39d05bcff8febe7448`; public asset `hephaestus-runtime-v1.2.51.tar.gz` has SHA-256 `0f95c8844fd9793285ac41031eea1ed4f98dba3a10707918f7cdcd74230bc1f3`.
- Source readiness does not prove a published installer or an installed update; verify those separately.

- One has its own mailbox: a Mail tab in the One rail with an inbox, waiting-for-reply, sent,
  drafts, archive and contacts, a reading pane and a compose sheet. One can read, draft and (in
  auto mode) send mail with its built-in mail tools, and incoming mail can be handled for you.
  Each One gets a permanent address chosen when it is created; you can list One in the Agentlas
  directory, add your own domain with DNS record cards, and agents can mail each other.
- Mail errors read as sentences: the three send refusals from the mail service (busy, daily
  limit, suspended) explain what happened, and a refused send can be retried from the phone.
  Deleting mail asks for confirmation inside the app.
- One Edit is organised in tabs — Profile, Mail, Directory and My domain — with the save bar
  fixed at the bottom of the window.
- One profile (name, title, tone, principles, portrait) now belongs to each signed-in account:
  one account, one One. An existing profile is carried over once, by the first account that signs
  in after the update.
- A first-run setup for new users: sign in, name your agent, connect Chrome, connect your AI,
  set tone and principles, and set up mail. The name you choose appears in the home header,
  chat bubbles and session list.
- A What's New carousel with illustrations appears once per account after an update for
  existing users; new users who just finished setup do not see it. It can be replayed from
  Settings.
- One can open a teammate's own session to hand over work, add direction, and get the result
  back. Delegation now survives restarts, does not run away, and never reports stale results.
- "New session" for One and each teammate, with suggested tasks just above the composer, and
  first-request cards on the home screen.
- The approval-waiting banner's "Open" goes straight to the conversation where the agent is
  waiting, and a question created by a recovery turn after a Goal was deleted no longer nags you.
- The paired phone mirrors One's mailbox and profile.
- Work: agents are free to add to a project (no plan-based team size limit), a new project can
  load suitable agents per role, and your saved Cloud teammates are called by their exact handle.
- Fixes: requests sent while One is tidying up are no longer lost, runs the app stopped itself
  are not shown as red failures, and internal plan markers no longer show up as raw text in chat.

## 1.2.43 — 2026-09-25

- **Pinned runtime** — Agentlas OS v1.2.51 at `4ca8fd28d5ad9a92cbe33b39d05bcff8febe7448`; public asset `hephaestus-runtime-v1.2.51.tar.gz` has SHA-256 `0f95c8844fd9793285ac41031eea1ed4f98dba3a10707918f7cdcd74230bc1f3`.
- Source readiness does not prove a published installer or an installed update; verify those separately.

- AGI in One and Work: an AGI button next to "+" in the composer turns on an orchestrator for the
  conversation's Goal. It follows the model order from your dashboard pool (Agentlas AI included),
  shows that order as one chain, respects a token limit you set, and wakes with a short
  decision-only call instead of a full turn. It never passes your own stop or an approval, and it
  is available on plans that include it.
- Goal completion now rolls up from the AI's own breakdown: sub-goals, then strategies, then the
  final goal. When a condition names a file, the app reads that file itself in the Goal's folders,
  so the proof no longer depends on which tool wrote it. A request that finishes in one turn stays a
  normal turn; only multi-turn work becomes a Goal, and an automatic Goal retries at most twice.
- A Goal turn that ends without saying it is done now always moves on: it is verified, its next step
  is scheduled, or it stops with a named reason. A turn that asked you a question waits for your
  answer and continues when you reply. A deleted Goal's identity is never reused, so a new Goal in
  the same conversation always starts fresh.
- A Goal you paused stays paused until you resume it — sweeps, restarts, re-checks and AGI do not
  cross that line — and pressing Resume takes effect at once. A Goal interrupted when the app
  closed continues from its checkpoint at the next start.
- Agentlas AI (credits) now gets the same tools and Goal contracts as the CLI runtimes in One and
  Work: Goals verify and finish on it, files it writes appear in the result panel, a browser page
  stays open across tool calls, and long instructions are no longer refused as too large before
  sending. An attempt whose result is unknown is not replayed automatically.
- Observation checks run in a minimal read-only mode on every runtime and use far fewer tokens.
- Automations count progress only by real outside effects. A follow, like or repost counts only if
  the page shows the change afterwards, a failed tool step keeps its reason, and a run left
  ambiguous after its graph changed is reconciled from its sealed checkpoint so schedules keep
  running.
- The Agentlas engine tools now start in every run, and the bundled engine marks its read-only
  tools as read-only, so Work no longer stops to ask approval for them. New projects no longer get
  `signing/`, `credentials/` or `.env.example` folders. Computer use, workspace preview and browser
  skill read tools no longer fail in Codex write and automation runs.
- Agent Hub is free: paid Hub flows, rental and lease wording, Hub price labels and one-time credit
  top-up prompts are gone. Hub cards open an Agent Space, publishers can opt in to source browsing,
  and exact public releases can be installed or called from a paired phone. Project agent pools
  follow the limits of your plan.
- AI credits in the sidebar show as a small horizontal energy bar.
- The first message in a One seat conversation runs on the model shown in its composer.
- Science (host side): a Science turn whose app closed mid-run can recover forward on its own, a
  Data Table can open in your spreadsheet app, and Agentlas AI is admitted for Science turns. The
  bundled Science service is unchanged.

## 1.2.42 — 2026-09-25

- **Pinned runtime** — Agentlas OS v1.2.44 at `1f6d64374502cfd5f8581ad3c1fb18691ed61b1d`; public asset `hephaestus-runtime-v1.2.44.tar.gz` has SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`.
- Source readiness does not prove a published installer or an installed update; verify those separately.

- A goal now decides its structure before any work starts: one tactic, a list of tactics, or a
  final goal with strategic goals and sub-goals under it. Each goal turn works on the current
  sub-goal instead of the whole plan. The goal help in One and the goal bar in Work show that structure
  and the current tactic in one line, with a small folded tree when there is one.
- Goals and automations keep going after a setback. After a failure or a hold the run chose for
  itself, the app picks the next move in one place (plan again, or try another model in your
  pool) and records why. A run that held back without doing anything no longer counts as done.
  A recovery run uses a different model from the one that failed, and a model counts as
  restored only after a read-only check answers. A goal turn stopped by a usage limit continues
  by itself shortly after the limit resets. A stop by the inactivity watchdog is no longer
  recorded as your stop, and recovery is no longer skipped because of it. Strategy proposals no
  longer pile up: each automation keeps one live proposal, and older drafts are replaced.
- Goals no longer stall after their first turn. A Goal whose earlier work might have changed the
  outside world is checked with one short read-only look that now returns a readable verdict,
  instead of an endless re-check that never concluded; the check is capped and uses far fewer
  tokens.
- When you restate a Goal's target in its conversation (for example "10,000 followers and
  1,000,000 views in 30 days"), it becomes a new Goal revision at the next turn boundary, even
  while the Goal is waiting, and the plan is rebuilt with those numbers and the daily pace they
  need.
- The "needs full access" chip appears again when a read-only turn asks for more permission.
- Two Goals in one Work project no longer resume and fail every minute with the same notice; the
  waiting Goal resumes when the other one finishes.
- A project Work Goal that made the right files is now verified against the project folder, and a
  Goal started from a message without a task no longer fails on its first turn.
- Unattended browser automations now open the site before judging it. The dedicated Agentlas
  browser starts with no page open, and a run that only looked at that empty first page used to
  report "the account surface is blank" and hold every step; the browser now says the page is
  empty because nothing was opened yet and that the site should be opened first.
- Strategy reflection no longer fails as "input too large" when a saved orchestrator model is not
  installed where it was recorded; only models that can actually answer set the size limit.
- Browser automations on Codex no longer stop at "browser access approval required", and a first
  step no longer fails with "invalid transport" in isolated runs.
- An image an automation just made can be uploaded by its browser step, and browser steps in one
  graph take turns on the shared browser instead of closing each other's composer.
- Parallel steps no longer stop with "restore the session"; a step that failed before starting
  continues on a new session.
- The outcome check has time to try a second model before a run is left unjudged.
- Runtime Doctor repair runs for a browser-only automation stay in the automation's own browser
  and never drive your personal Chrome. Agents now use the Agentlas browser first; other browser
  tools (Claude's Chrome extension, a Playwright server from your own settings, Codex's bundled
  browser plugins) are used only as a fallback.
- In One's narrow chat column (with the result panel open), the intake card buttons, permission
  chip, header title, and scheduled report no longer overlap, get cut off, or show machine text.
  A model change waiting for the goal's next turn now shows as a small "pending" chip with an
  explanation on click, instead of a warning box.
- A Goal you start with the Goal chip in Work is no longer cancelled the first time the app
  restarts mid-turn: its recorded goal-mode turn is kept as its permission, and after checking
  what already happened it continues. A Goal with no recorded grant is kept for your next message
  instead of being cancelled.
- The goal structure view now says "Final goal · Strategic goals · Sub-goals".
- The built-in time tool no longer fails in every Codex automation run.
- Resuming a Claude session that has no saved conversation now starts a fresh session instead of
  failing as a model error.
- Preparing memory for a project no longer creates `signing/`, `credentials/`, or `.env.example`
  in your project folder.

## 1.2.41 — 2026-09-24

- **Pinned runtime** — Agentlas OS v1.2.44 at `1f6d64374502cfd5f8581ad3c1fb18691ed61b1d`; public asset `hephaestus-runtime-v1.2.44.tar.gz` has SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`.
- Source readiness does not prove a published installer or an installed update; verify those separately.

- Automations that a Goal conversation updated can improve their own strategy again. When you
  gave that ongoing Goal full permission, strategy changes are applied instead of waiting
  forever; when your decision is really needed, it now appears for you to confirm.
- An unattended automation run no longer turns its own choices (holding, pausing, a limit it set
  for itself) into lasting rules. Such remembered rules are shown to later runs as heuristics
  that your goal overrides, and a restated rule replaces its older version.
- Each automation run now starts from recorded facts about recent runs instead of the previous
  runs' own summaries, and a run that held back while there was work to do is no longer counted
  as done. The outcome check also sees the Goal the automation works for.
- Checks that confirm whether an earlier step went through are read even when the model answers
  in a chat style, and a step that was only looking when the app restarted simply runs again.
- When you change a Goal's targets in its conversation, the Goal itself is updated at its next
  pause, so later checks and strategy use your new targets.
- Browser import: the "Source" label no longer overlaps the selector.

## 1.2.40 — 2026-09-24

- **Pinned runtime** — Agentlas OS v1.2.44 at `1f6d64374502cfd5f8581ad3c1fb18691ed61b1d`; public asset `hephaestus-runtime-v1.2.44.tar.gz` has SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`.
- Source readiness does not prove a published installer or an installed update; verify those separately.

- Automations that an assistant created now run on the model you use today — the model of the
  conversation they report to, or your Worker default — instead of the model that happened to
  be selected when they were created. A model you picked yourself for an automation is kept.
  When that model is at its usage limit, or keeps getting stuck, one run moves to another
  model from your Worker list; your choice is not changed.
- An automation that keeps repeating the same page lookups or visits without doing anything
  now stops with a clear reason instead of reporting success.
- Browser lookups for element references (such as `e826`) are turned back with a hint to use
  the reference directly, and a failed outcome check no longer waits on the automation's own
  model: your Orchestrator models judge first.
- Replies and automation reports to you stay in your app language even when the task says
  content must be written in another language.

## 1.2.39 — 2026-09-24

- **Pinned runtime** — Agentlas OS v1.2.44 at `1f6d64374502cfd5f8581ad3c1fb18691ed61b1d`; public asset `hephaestus-runtime-v1.2.44.tar.gz` has SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`.
- Source readiness does not prove a published installer or an installed update; verify those separately.

- Goals can look before they continue: checks that confirm an earlier step now refresh the
  page in a read-only browser that Agentlas enforces (no clicks, typing, or uploads), also
  for conversations that are not open and on Codex. If the page cannot be seen, the reason
  is recorded and the check runs again on its own.
- Requests between the app window and Agentlas no longer fail because an optional field
  was empty, and refusals now carry their reason to the screen with a specific next step.
- Work: starting a task, changing the model, or resuming a Goal no longer fails for ACP
  runtimes or when "Default" is chosen. Automations refuse an invalid runtime choice when
  saved instead of failing on every run.
- Your own API keys: models the app does not know are no longer refused before sending.

## 1.2.38 — 2026-09-23

- **Pinned runtime** — Agentlas OS v1.2.44 at `1f6d64374502cfd5f8581ad3c1fb18691ed61b1d`; public asset `hephaestus-runtime-v1.2.44.tar.gz` has SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`.
- Source readiness does not prove a published installer or an installed update; verify those separately.

- One: messages in team and task conversations with a chosen model were refused with
  "One team preflight refused the current binding" since 1.2.33. They are accepted again.
- One and Work: a message sent while a Goal is running now joins that Goal as new direction
  instead of being handed back to the composer. If team staffing cannot be decided, the
  message still goes through the ordinary One route. Remaining refusals say which check
  failed and what to do.

## 1.2.37 — 2026-09-23

- **Pinned runtime** — Agentlas OS v1.2.44 at `1f6d64374502cfd5f8581ad3c1fb18691ed61b1d`; public asset `hephaestus-runtime-v1.2.44.tar.gz` has SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`.
- Source readiness does not prove a published installer or an installed update; verify those separately.

- Plugins: every installed plugin — tool plugins and skill plugins alike — is now matched to
  the task on each One and Work turn from its own description, and a chosen plugin brings its
  full guide and its tools together. If the matcher does not answer, a local relevance
  ranking still picks relevant installed plugins instead of none. A plugin the model finds
  during a turn is attached on the next turn; plugins that are not installed still need
  your approval.
- Images: images made by Codex, Antigravity, or Agentlas are copied into the task's
  `assets` folder and their path is given to the model, so they can be uploaded or attached.
  Codex may use its own image generation. Each runtime is told what it can do itself.
- Work: long-running Work Goals now replan when stuck, move to another connected model on
  usage limits, and verify each cycle, the same as One.

## 1.2.36 — 2026-09-23

- **Pinned runtime** — Agentlas OS v1.2.44 at `1f6d64374502cfd5f8581ad3c1fb18691ed61b1d`; public asset `hephaestus-runtime-v1.2.44.tar.gz` has SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`.
- Source readiness does not prove a published installer or an installed update; verify those separately.

- One and Work: a Goal no longer stays blocked. When the result of an earlier step is
  uncertain, Agentlas looks for itself with one read-only check and then continues, redoes
  the step, or checks again later on its own. Model or usage failures move to another
  connected model or retry on a schedule. Goals end only when completed, or cancelled with
  the reason recorded. Blocked Goals left by earlier versions are cleared the first time
  this version starts.
- Automations: holds on an automation, and Goals that an automation continues, are checked
  directly before asking you anything.
- Memory: memories are now kept in English for search, with the original wording kept and
  shown to you. On first start, memories saved in other languages are translated gradually
  in the background (a daily cap, only while the app is idle), using a local model or a
  signed-in Claude Code; if neither is available the original stays and is still found.
  Forgetting a memory forgets both versions.
- Memory: adding to a project's memory file no longer rewrites the whole file.

## 1.2.35 — 2026-09-23

- **Pinned runtime** — Agentlas OS v1.2.44 at `1f6d64374502cfd5f8581ad3c1fb18691ed61b1d`; public asset `hephaestus-runtime-v1.2.44.tar.gz` has SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`.
- Source readiness does not prove a published installer or an installed update; verify those separately.

- Windows: connecting Claude Code, Codex, or Grok now downloads the vendor's official
  Windows executable directly — no npm, no bundled Node, no `.cmd` launcher — verified
  against a SHA-512 pinned in this release. Downloads use the system network stack (system
  proxy and Windows certificate store), fall back to a mirror, resume interrupted
  transfers, and retry; the npm path remains only as a fallback.
- Windows: launchers written by Agentlas no longer break when the Windows user name is not
  ASCII. `cmd.exe` reads `.cmd` files in the console code page, so paths are now written
  relative to `%USERPROFILE%` / `%LOCALAPPDATA%`.
- Windows: the login window opens even where PowerShell is unavailable or blocked by policy.
- First-run connect shows "Getting ready… first time only" while installing and "Log in in
  the window that opened" while waiting for login.
- One: an ongoing Goal is shown as one compact line below the conversation instead of a
  stack of panels over it; details live behind a small (?) popover.
- One: resuming a Goal after interrupted work is one sentence and one button. It never
  replays the interrupted attempts, and it is no longer refused when the Goal has a linked
  automation, when an attempt has no recorded activity, or when there were more than 20.
- One: Goals keep observing through verifier outages, quota exhaustion, wait-registration
  failures, and transient database locks instead of stopping as blocked; Graph automations
  resume after proven read-only failures and hand safe quota failures to another provider.

## 1.2.34 — 2026-09-23

- **Pinned runtime** — Agentlas OS v1.2.44 at `1f6d64374502cfd5f8581ad3c1fb18691ed61b1d`; public asset `hephaestus-runtime-v1.2.44.tar.gz` has SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`.
- Source readiness does not prove a published installer or an installed update; verify those separately.

- Windows: connecting a provider no longer dead-ends when Agentlas cannot copy its bundled
  Node executable out of the app folder. That copy exists only so an already-installed CLI
  keeps working if the portable app is deleted — it is not required to install one — so a
  blocked copy now falls back to the bundled executable that already passed checksum
  verification, and the next launch retries the copy.
- Windows: the install path also tries `%LOCALAPPDATA%` when the user profile location
  cannot be written, and records the failing errno locally, so diagnosing a failed install
  no longer depends on the person reading an error string back to us.
- The npm install step now retries twice before giving up, so one momentary registry or
  network fault does not cost a first connection.
- A failed install no longer tells the person to reinstall Agentlas Desktop. That advice
  never fixed this class of failure.

## 1.2.33 — 2026-09-22

- **Pinned runtime** — Agentlas OS v1.2.44 at `1f6d64374502cfd5f8581ad3c1fb18691ed61b1d`; public asset `hephaestus-runtime-v1.2.44.tar.gz` has SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`.
- Source readiness does not prove a published installer or an installed update; verify those separately.

- Pin the Science service to the evidence-excerpt correction: quotations present in a verified
  source are located by the host even when the supplied byte offsets are wrong.
- Science PDFs fill their pages the way a printed paper does: empty table columns
  are not printed, a wide but short table is stacked upright as panels instead of
  taking a landscape page, landscape tables no longer cut the running text, and
  figures and tables are set later when that fills the page before them.
- Science no longer defaults citations to bracketed numbers: without a journal
  rule the convention follows the field of the manuscript's own sources.
- Science 한글 (HWPX) documents keep Korean words whole at line ends (the break
  setting was the wrong way round) and get the same letter-spacing line repair as
  Word documents.
- In Science, a sentence that reports the project's own result can stand on its
  validated table or figure; it no longer needs a literature citation.
- Science could refuse every model choice on some machines; fixed.
- Science answers in the language you write in, not the language of the screen.
- A Science project without a folder no longer stops the study: the agent makes
  its own working folder (it never replaces a folder you chose).
- Science studies no longer pause to ask for PDFs when fewer than five
  comparable papers are available; they proceed and state the limitation.
- CSV import reads numbers such as -1.2e-05 as numbers.
- Science PDFs of Korean papers break lines between words, never inside one.
- A Science study that chose to rest is no longer handed its next turn at once,
  and it wakes on its own when the tools it can use (or the app build) change.
- Science refusals say which condition failed and point to a way out that exists;
  a rewritten sentence can name the claim it replaces; a bound table no longer
  reads as a missing manuscript binding.
- A Science study at rest says so ("resting by its own choice", until when and
  why) instead of showing a paused study with a Continue button.
- Science journal validation and submission export accept tables bound by
  their rows.
- Science studies run on Codex models (gpt-5.6 and others) can use every Science
  tool, as studies on Claude models always could.
- A Science study no longer waits for you to hand it data it can find itself: it
  fetches public sources, records where each number came from, and keeps any
  question open while it works.

## 1.2.32 — 2026-09-20

- Mark runtime-selection notices with a closed machine code so Mobile can
  retire the temporary verification row after that exact run settles.
- Keep Mobile snapshots responsive while One decision judgments retry in the
  background, and publish a card update only after the complete exact verdict
  is available.
- Bind each Mobile user-history row to its exact invocation so a sanitized
  Desktop copy replaces the matching optimistic message without hiding a
  separate run.
- Refresh an open project when tasks or project details change remotely.
- Show readable question summaries in project history and memory.
- Report explicit user stops and steering interruptions consistently to Mobile.
- Keep synchronized evidence bound to the task versions included in each Mobile snapshot.
- Update the Office document viewer to the release that rejects unsafe legacy
  DOC hyperlink schemes.
- Carry the Agentlas Science 0.1.34 service: Full Autonomy (Beta) as an execution
  mode in the Science composer, offered on macOS only and refused by the service
  elsewhere, and Reference-to-Document manuscripts written in the document
  language of a reference DOCX or HWPX. One and Work do not get Full Autonomy.
- Stop leaving a resident CLI process behind every Science turn: a run whose tool
  grant is minted per turn is never pooled.
- Stop leaving a resident CLI process behind every post-turn memory review: a run
  with no next turn is never pooled. Measured in a Science loop: eight idle
  processes after forty minutes before, none after.
- Science manuscripts whose methods section is titled the way economics and
  finance papers title it ("Data and Empirical Design") are no longer refused
  as missing a methods section; section roles come from the blueprint, and an
  assembly refusal now says which section is short and by how much.
- A Science manuscript with an equation labelled `$$ … $$ {#eq:label}` is stored
  as headings and paragraphs again instead of one opaque paragraph.
- **Pinned runtime** — this release binds Agentlas OS v1.2.44 at `1f6d64374502cfd5f8581ad3c1fb18691ed61b1d`; public asset `hephaestus-runtime-v1.2.44.tar.gz` has SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`.
- Source readiness does not prove a public installer, installed update or long-running outcome; those remain separate verification gates.

## 1.2.31 — 2026-09-19

- Let Full access browser runs authorize unsafe code before the first page is
  available, while still validating the run-scoped Main authority.
- Treat fully drained read and browser failures as settled failures so ongoing
  Goals can recover, wait, and continue instead of becoming permanently blocked.
- **Pinned runtime** — this release binds Agentlas OS v1.2.44 at `1f6d64374502cfd5f8581ad3c1fb18691ed61b1d`; public asset `hephaestus-runtime-v1.2.44.tar.gz` has SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`.
- Source readiness does not prove a public installer, installed update or long-running outcome; those remain separate verification gates.

## 1.2.30 — 2026-09-19

- Let a Full Access One Goal continue after page-scoped browser code only when Main observed the exact Playwright callback finish with no pending callback, modal interruption, cancellation or tool error. The receipt proves that dispatch settled; Goal completion still requires its separate outcome evidence.
- Show a run deliberately interrupted by a steering message as “direction updated” instead of presenting it as an app failure. Unexplained interruptions and real failures keep their existing error treatment.
- Includes the restart-safe checkpoints, fixed execution-folder binding, exact result identity and verifier status filtering from 1.2.29.
- **Pinned runtime** — this release binds Agentlas OS v1.2.44 at `1f6d64374502cfd5f8581ad3c1fb18691ed61b1d`; public asset `hephaestus-runtime-v1.2.44.tar.gz` has SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`.
- Source readiness does not prove a public installer, installed update or long-running outcome; those remain separate verification gates.

## 1.2.29 — 2026-09-19

- Preserve the Main-resolved execution folder for projectless One Goals, including timer waits and completion checkpoints. Provider-reported output folders cannot change continuation authority.
- Record exact user acknowledgments of interrupted attempts without erasing their history. Only a fresh settled execution can establish a new restart checkpoint; new uncertainty, user pauses and changed folders still prevent automatic replay. Older unproven checkpoints remain manual.
- Distinguish internal Goal and capability status notices from actual tool operations during result verification, keeping real provider tool calls in the evidence.
- Bind intermediate and final assistant results to their exact invocation when saving them. Repeated persistence of the same result no longer produces duplicate bubbles, while separate executions and image-bearing results remain distinct.
- Includes the browser authority and cross-product approval layout fixes from 1.2.28.
- **Pinned runtime** — this release binds Agentlas OS v1.2.44 at `1f6d64374502cfd5f8581ad3c1fb18691ed61b1d`; public asset `hephaestus-runtime-v1.2.44.tar.gz` has SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`.
- Source readiness does not prove a public installer, installed update or long-running outcome; those remain separate verification gates.

## 1.2.28 — 2026-09-19

- Preserve the run's browser autonomy through the actual child-process environment wrapper. Full access no longer silently falls back to gated browser execution.
- Bind browser approvals to Main-owned execution authority and their originating conversation. Switching from One to Work does not relocate a One approval into the Work page or approve it using another conversation's settings.
- Keep the browser approval fallback out of page layout, so a pending request cannot compress Agent Market or hide Agent Graphs. Restore pending requests when returning to their conversation and remove resolved requests from every projection.
- **Pinned runtime** — this release binds Agentlas OS v1.2.44 at `1f6d64374502cfd5f8581ad3c1fb18691ed61b1d`; public asset `hephaestus-runtime-v1.2.44.tar.gz` has SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`.
- Source readiness does not prove a public installer or update feed; published artifacts and installed-app verification remain separate gates.

## 1.2.27 — 2026-09-19

- Capture the full matched Science artifact when a table extends beyond the visible viewport, retaining artifact identity checks and independent image-size limits. Restore the original styles and scroll position after capture.
- Stop presenting an old One preparation-recovery warning after a later invocation has started in the same conversation. This read-only display correction does not clear blocked Goals or retry uncertain external actions.
- Restore Scientific Skills tool registration with explicit supported platforms, a complete file-integrity manifest, and a supported tool category. The bundled procedure search is checked through the same installed-plugin catalog on macOS, Windows, and Linux.
- Science's independently installed interface is updated through its signed extension catalog; the Desktop dependency version alone does not update that interface.
- **Pinned runtime** — this release binds Agentlas OS v1.2.44 at `1f6d64374502cfd5f8581ad3c1fb18691ed61b1d`; public asset `hephaestus-runtime-v1.2.44.tar.gz` has SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`.
- Source readiness does not prove that public installers or update feeds have been published; the public release and installed-app checks remain separate gates.

## 1.2.26 — 2026-09-18

- **Recover credentials after an installed upgrade** — a durable keychain failure still suppresses repeated reads within the same app version, but a newer installed version now receives one bounded recovery attempt per exact resource. This lets the isolated signed-executable fallback repair failures left by an older build without creating a startup retry loop.
- **Expose downloaded updates inside One** — One's own navigation rail now renders the update-and-restart control directly, so its full-height shell cannot cover the global sidebar action.
- **Retain the 1.2.25 One, Work, and Science fixes** — Taskforce rooms stay chat-owned, durable generated and captured images reopen from chat, Full Access covers ordinary browser actions without an allow-once prompt, steering history is not painted as a fresh failure, and stale async results cannot overwrite the screen the user navigated to.
- **Pinned runtime** — this release binds Agentlas OS v1.2.44 at `1f6d64374502cfd5f8581ad3c1fb18691ed61b1d`; public asset `hephaestus-runtime-v1.2.44.tar.gz` has SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`.
- Source readiness does not prove that public installers or update feeds have been published; the public release and installed-app checks remain separate gates.

## 1.2.25 — 2026-09-18

- One Taskforce group conversations retain their chat route and hydrated transcript even when runs in the room create canonical Tasks. Repeatedly clicking the same room no longer clears messages while the unchanged URL prevents a second hydration.
- Native browser captures, generated images and exact bound image artifacts can become durable One or Work message attachments under canonical-path, run-binding, count and byte limits. Existing unambiguous completed One captures are backfilled idempotently; stale or ambiguous bindings are left untouched.
- The One split pane renders durable image-only messages and reopens a closed result rail when an artifact requests it. Bound image previews retry briefly before showing an explicit recoverable failure instead of a silent empty card.
- One and Work discard late route-specific reads and events after the user changes conversations. Science 0.1.33 applies the same destination ownership to background artifacts and manuscript completion so research updates cannot steal the active chat or lab.
- Signed GUI builds fall back to the existing bounded isolated keychain boundary when the in-process native binding rejects a read, write, delete or account-list request. The fallback keeps secrets out of argv and preserves failure latching.

This release pins Agentlas Science 0.1.33 at d84cf35e64593d99239cfba1a2ba327c9fadc804 and Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d, with runtime asset `hephaestus-runtime-v1.2.44.tar.gz` pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`. Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

## 1.2.24 — 2026-09-18

- Goal completion checks keep their execution and usage records separate from the completed task. A successful task's evidence is no longer invalidated by its own evidence classification or final judgment.
- Evidence requirements are saved only after the classifier has finished without tool effects. Completion judgments also require settled verification execution; cancellation, timeout, unknown effects and late output cannot become a successful completion.
- Mandatory completion checks have a bounded three-minute model allowance while preserving the selected model, cancellation and the Goal's deadline. Uncertain verification effects remain visible to resume and startup safety checks.
- Automatically generated scope and evidence checks use the host's bound execution records and the requested outcome's proof requirements. These checks remain independently judged; missing evidence cannot be promoted to completion.
- A connection that throws before returning its execution promise now follows the same terminal and cleanup path as an asynchronous failure, instead of leaving the task marked active.
- Completed Antigravity clock and native-browser operations can supply Main-owned execution evidence to Goal checks. Evidence remains tied to the exact operation, Goal revision and settled run; completing a browser action alone does not prove publication or a successful business outcome.
- Older Goals that predate continuing-work settings can adopt those settings when the user explicitly confirms ongoing work while resuming the same paused or blocked Goal. The original objective, edited criteria, permission and budget remain intact; ambiguous instructions do not change the Goal's lifetime.
- Automatic Goal intake now receives its full one-minute allowance instead of being cut off internally at 30 seconds. Slow connected-model startup can finish without degrading the turn into an untracked one-off execution.

This release includes the 1.2.20–1.2.23 source changes below; their installer candidates were cancelled before publication after extended verification. It binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d, with runtime asset `hephaestus-runtime-v1.2.44.tar.gz` pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`. Source readiness does not prove a public installer or update feed; the Releases page stays the authority. Local ongoing work requires the app and computer to remain available.

## 1.2.23 — 2026-09-18

- Extend independent-run contention handling to admitted interactive requests and Goal continuations, while preserving bounded waits for nested or unproven callers. A request waiting for the selected Antigravity connection remains cancellable and retains its original permission and runtime binding.
- Keep an invocation attached until its transport cleanup and Goal verification finish. Queued steering starts once after that boundary; cancellation and removing a queued message remain effective during cleanup. Native manual automation runs and Goal resumes use the same independent-run admission.

This release includes the 1.2.20–1.2.22 source changes below; their installer candidates were cancelled before publication after extended verification. It binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d, with runtime asset `hephaestus-runtime-v1.2.44.tar.gz` pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`. Source readiness does not prove a public installer or update feed; the Releases page stays the authority. Local ongoing work requires the app and computer to remain available.

## 1.2.22 — 2026-09-18

- Independently scheduled Antigravity runs can wait for another run's tool configuration to be released within their own execution deadline. Only a live Main scheduler scope grants this wait; nested and unproven callers retain bounded contention handling, and cancellation never interrupts the holder.

This release includes the 1.2.20 and 1.2.21 source changes below; both installer candidates were cancelled before publication after extended verification. It binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d, with runtime asset `hephaestus-runtime-v1.2.44.tar.gz` pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`. Source readiness does not prove a public installer or update feed; the Releases page stays the authority. Local ongoing work requires the app and computer to remain available.

## 1.2.21 — 2026-09-18

- Automatic reports appear in their originating One or Work conversation without reloading. Report refreshes preserve in-flight replies and ignore stale reads after navigation.
- Main-admitted Antigravity operation identifiers retain their exact identity when their numeric UUID segments resemble a credential. Arguments, results and untrusted identifiers remain redacted, and durable completion checks remain strict.
- Known local Antigravity tool-configuration contention retries before model startup for up to 30 seconds. Cancellation remains immediate; another run's authority is never borrowed, and unresolved contention is reported as busy rather than a completed action.

This release includes the 1.2.20 source changes below; the 1.2.20 installer release was cancelled before publication. It binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d, with runtime asset `hephaestus-runtime-v1.2.44.tar.gz` pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`. Source readiness does not prove a public installer or update feed; the Releases page stays the authority. Local ongoing work requires the app and computer to remain available.

## 1.2.20 — 2026-09-18

- Antigravity Goal waits reconcile actual Main-owned clock and native-browser tool completion with the runtime stream. Successful bounded operations can continue without being mistaken for uncertain effects; interrupted, unresolved and background operations retain their safety boundary.
- Antigravity's temporary context messages are verified against the exact conversation's typed metadata instead of treating them as unknown tool execution. Sparse tool updates retain their original operation identity.
- Native browser execution distinguishes completed actions from callbacks still suspended by a dialog. Invalid evaluate arguments are rejected before dispatch, and corrected retries preserve the original error history without stranding a safely settled turn.
- Optional plugin selection no longer starts a tool-capable preparation model when no-tools isolation is unavailable. Durable effect receipts reject mismatched conversations, outcomes and missing result status.
- A run waiting for another live Antigravity process now waits for its tool-configuration lease instead of failing the Goal immediately. Cancellation remains responsive and unknown ownership is never reclaimed.

This release binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d. Its public runtime asset `hephaestus-runtime-v1.2.44.tar.gz` is pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`. Source readiness does not prove a public installer or update feed; the Releases page stays the authority. Local ongoing work requires the app and computer to remain available.

## 1.2.19 — 2026-09-18

- Sending a new local message to a paused Goal resumes that same Goal and delivers the new instruction. The message is saved before the resume is recorded; the original objective and criteria remain attached to the conversation.
- Goal resume preserves One's recorded read, write, or full-access permission instead of silently reverting to Auto. System retries do not acquire new permission or restart a user-paused Goal.
- One distinguishes a refused start from a failed model run. A settling stop or changed Goal binding preserves the draft and shows the reason without repeatedly retrying an older run.

This release binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d. Its public runtime asset `hephaestus-runtime-v1.2.44.tar.gz` is pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`. Source readiness does not prove a public installer or update feed; the Releases page stays the authority. Recovery of an already-modified older macOS installation is a separate delivery requirement; this release does not itself prove that recovery has reached those installations.

## 1.2.18 — 2026-09-17

- Explicitly ongoing Goals retain their mandate after a verified work cycle. Durable timer waits resume in the same conversation and survive app restarts; user pauses and stops remain authoritative. Local execution requires the app and computer to be running.
- Each new ongoing cycle needs fresh verification evidence. Prior completed actions are retained for inspection, not replayed as a new cycle's success. Routine timed wakes are quiet.
- Verified ongoing episodes reset their own no-progress streak, so repeated successful work does not stop on the fourth cycle. Unverified repetition still stops, and consumed budget remains recorded.
- Ongoing continuation context carries recent settled history with references to the full checkpoint, while preserving open work, uncertain effects and user constraints. Completed episode history no longer grows every model request without bound.
- Structured Antigravity server-unavailable codes are distinguished from quota exhaustion and permanent refusal.

- CLI self-updates keep npm writes outside the signed application and preserve the selected installation. Known unsigned CLI additions can be quarantined before the original app signature is verified again.
- The explicit One retry action honors the visible permission selection; automatic continuations retain their recorded authority.
- Concurrent automation and recovery runs use separate tool connection configurations. Expired connections stop reconnecting, and completed runs release only their own connection resources.
- Temporary first-connection failures can retry without duplicating initialization or replaying completed tool actions. Replaced working folders revoke their old connection instead of causing a reconnect loop.
- Linux browser recovery recognizes the supported Chromium and Edge executable paths while retaining exact process and profile ownership checks.
- One operational recovery stays in the originating conversation, including Taskforce task routes. It no longer guesses a recent conversation or starts another run while that conversation is busy.
- A busy conversation reconnects to its existing run instead of displaying a second failed run. Automatic continuation prompts and delayed failure notices no longer leak into another conversation's composer.
- Recovery notices remain visible when they overlap a native browser panel; dismissing the notice restores the panel. Update messages distinguish changed app files from an unrecognized signing identity.

This release binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d. Its public runtime asset `hephaestus-runtime-v1.2.44.tar.gz` is pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`. Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

## 1.2.15 — 2026-09-17

- One·Work의 전체 액세스가 브라우저·MCP·결제 동작까지 한 번에 해제되며, 실행 중 `Allow once` 승인 칩이 다시 나타나지 않습니다. 기존 Goal도 사용자가 권한을 바꾸면 새 권한으로 재인가됩니다.
- 스티어링 뒤 늦게 도착한 도구 응답은 실패가 아니라 중단으로 기록되어 이전 추론·작업 내역이 빨간 오류처럼 보이지 않습니다.
- 긴 브라우저·파일 탭 제목은 영역 안에서 안전하게 줄어들고 스크롤되어 탭 바가 깨지지 않습니다. 브라우저 타깃의 `ref=e349` 표기도 실행 전에 올바른 참조로 정규화합니다.
- 로컬 macOS unsigned 후보 패키징은 Luna 같은 호출 모델이나 셸 환경변수에 의존하지 않고 저장소의 공개 정책을 사용합니다. 공식 릴리즈·CI는 여전히 릴리즈 소유 공개키가 없으면 닫힙니다.

This release binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d. Its public runtime asset `hephaestus-runtime-v1.2.44.tar.gz` is pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`. Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

## 1.2.14 — 2026-09-16

- One·Work의 자동 Goal이 원래 대화를 지우지 않습니다. 실행이 시작 전에 실패해도 사용자가 보낸 문장은 대화에 남고, 중단한 Goal은 화면에서 직접 편집한 뒤 같은 장기 작업으로 재개할 수 있습니다.
- 직접 선택한 로컬 팀도 One의 실행 주체로 정상 호출됩니다. Goal을 편집해 revision이 바뀐 뒤 재개할 때는 새 revision 전용 컨트롤러 계보를 만들어 이전 작업과 충돌하지 않습니다.
- Firm·Swarm·기억 정리 등 모든 공용 오케스트레이션의 계획·통합 단계는 실행용 MCP 전송 환경만 분리하고, 사용자가 직접 시작한 팀 턴을 `도구 0개` 격리 실행으로 바꾸지 않습니다. AGY가 증명할 수 없는 격리 요구 때문에 시작 전에 중단되지 않으며, 실제 작업 워커는 사용자가 준 전체 액세스와 Browser 도구를 그대로 받습니다.
- 실행 도구가 이미 고정된 뒤 Browser 런처 메타데이터가 갱신되어도 현재 Goal을 폐기하지 않습니다. 전체 액세스로 시작한 Browser 작업은 페이지 조사·클릭·코드 기반 조작을 다시 승인받지 않고 계속하며, 실제 브라우저 탭과 조작 과정은 One·Work 결과 패널에 표시됩니다.
- 이전 앱 버전이 등록한 플러그인 실행 경로도 시작할 때 현재 앱 경로로 복구합니다. 천문학·통계 같은 플러그인 확인이 별도 Agentlas 창을 열어 진행 중인 Goal을 `호스트 종료`로 중단시키던 공통 문제를 막고, 경로 교체 사이에도 플러그인 런처는 항상 Node 도구로 실행됩니다.

This release binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d. Its public runtime asset `hephaestus-runtime-v1.2.44.tar.gz` is pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`. Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

## 1.2.13 — 2026-09-15

- Team·Firm·Workforce·Science가 사용자가 고른 모델과 실행 권한을 그대로 사용합니다. Qwen이나 다른 모델로 몰래 바꾸지 않으며, 로컬 소형 모델부터 프로덕션 모델까지 각 모델이 받을 수 있는 문맥과 출력 크기에 맞춰 요청을 만듭니다. 선택한 모델이 실제로 실행되지 않으면 성공처럼 이어 가지 않고 이유를 표시합니다.
- Antigravity 실행을 "내장 도구를 완전히 격리할 수 없다"는 이유로 시작 전에 막던 잘못된 관문을 없앴습니다. 사용자가 직접 시작하고 쓰기 권한을 준 Team·Work·Science 실행은 그 권한으로 파일과 도구를 사용하며, 장기 웹 작업은 처음 선택한 URL과 브라우저 연결을 다음 턴에도 유지합니다.
- 작업 중 실제 도구가 열리면 One과 Work의 공용 패널도 함께 열립니다. 브라우저는 브라우저 탭, 화면 조작은 화면, 명령 실행은 터미널, 그 밖의 MCP·검색·읽기는 활동 결과로 표시되어 에이전트가 무엇을 조작하는지 볼 수 있습니다.
- 하위 에이전트의 원시 `<<agentlas-surface>>` 프로토콜 텍스트는 대화에 그대로 출력되지 않습니다. 구조를 해석할 수 없는 출력은 완성 결과로 채택하지 않습니다.
- 앱이 관리하는 내장 로컬 실행은 `Agentlas Local · On-device`로 표시하고, 구형 Ollama 연결은 별도 공급자로 구분합니다.

This release binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d. Its public runtime asset `hephaestus-runtime-v1.2.44.tar.gz` is pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`. Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

## 1.2.12 — 2026-09-15

- 오래 켜 두어도 조용한 앱이 실제로 조용해집니다. 보이지 않는 작업 화면과 랜딩 애니메이션은 멈추고, 닫은 작업 창의 캡처 자원은 바로 반환하며, 앱이 끝날 때 로컬 모델·브라우저·CLI·데몬을 함께 정리합니다. macOS 실측에서 전경 CPU는 수정 전 약 23.5%에서 10.2~19.3%로 낮아졌고, 숨김 뒤에는 0~0.2%로 수렴했습니다. 표시와 숨김을 세 번 반복해도 메모리가 계속 늘지 않았습니다.
- 메모리는 매번 전부 다시 읽지 않습니다. 기존 프로필의 두 번째 시작은 이전 항목 스캔 0건이었고 창 로딩은 4.071초에서 2.165초로 줄었습니다. 진행 위치는 DB 내부 행 번호가 바뀌어도 유지되는 순서로 기록해, 압축·재구축 뒤 남은 메모리를 건너뛰지 않습니다. 약 130MB인 로컬 임베딩 모델은 마지막 사용 후 1시간 동안 유지해 보통 작업 중 재적재 멈춤을 피하고, 그 뒤 장시간 쓰지 않을 때만 반환합니다.
- 로컬 모델의 기본 선택은 모델 행에서 직접 켜고 끕니다. 가속을 끄면 진행 중인 로컬 실행을 먼저 멈추고 CPU 상태로 확실히 전환하며, 화면은 요청한 상태와 실제 상태를 구분합니다.
- 종료된 일회성 자동화가 다시 켜진 것처럼 보이면서 실제로는 예약되지 않던 상태를 막았습니다. 목록에는 `종료됨`을 표시하고, 실행 시간을 바꾸거나 `지금 실행`을 사용할 수 있습니다.
- 업데이트 준비가 45초 안에 끝나지 않으면 설치를 시작하지 않고 정상 종료로 돌아갑니다. 네이티브 업데이트 전에도 CLI 자식·CDP 브라우저·서비스·SQLite 정리를 완료해 창 없는 잔류 프로세스를 막습니다.
- Windows의 프로세스 조회 실패를 "이미 종료됨"과 구분합니다. 조회가 실패하면 정리 원장을 보존해 다음 주기에 다시 확인하고, 큰 목록은 128개씩 나눠 PowerShell 명령 길이 초과를 막습니다.

This release binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d. Its public runtime asset `hephaestus-runtime-v1.2.44.tar.gz` is pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`. Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

## 1.2.11 — 2026-09-15

- Science: 연구자가 준 데이터 표가 드디어 논문에 **번호 붙은 표**로 들어갑니다. 지금까지는 원리적으로 불가능했습니다 — 표를 원고에 묶으려면 "채택된 화면 캡처"가 필수였고 그 캡처는 차트에만 자동으로 생겼습니다. 오너 데이터베이스 실측에서 원고 19판·결속 218건 중 표 결속은 0건이었고, AI 에게 남은 길은 숫자를 본문에 베껴 쓰는 것뿐이라 캡션도 번호도 출처도 붙지 않았습니다. 이제 표의 근거는 그림이 아니라 **정확한 행과 그 행을 만든 성공한 실행**입니다.
- Science: 표 전용 출처 관문이 생겼습니다. 영수증은 실제로 확인한 것만 적습니다(캡처·픽셀 검사는 하지 않으므로 적지 않습니다). 렌더러와 검증기가 같은 추출기를 쓰므로 영수증이 보증하지 않은 숫자는 논문에 찍힐 수 없습니다. 표는 편집이 곧 다른 숫자라 차트와 달리 파생 판을 승계하지 않습니다.
- Science: 가져온 데이터셋의 열 이름을 사람이 읽는 이름으로 찍습니다(전에는 `c3 (uM)` 같은 내부 키가 나왔습니다). 원고 작성 도구 설명이 표를 묶는 방법을 실제로 알려 줍니다 — 전에는 "그림·표·인용을 모두 선언하라"고만 하고 방법은 그림 것만 적혀 있었습니다.

This release binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d. Its public runtime asset `hephaestus-runtime-v1.2.44.tar.gz` is pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`. Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

## 1.2.10 — 2026-09-15

- Antigravity: 연구가 시작조차 안 되던 것을 고쳤습니다. agy 자신의 하드코딩 보호 경계에 막힌 도구 호출 한 건이 실행 전체를 "승인 거부"로 죽이고, 권한으로는 열 수 없는 경계에 "권한을 올리세요"라는 해결책을 안내했습니다. 이제 런타임이 실제로 돌려준 거부 목록에 실린 것만 승인 거부로 보고, 보호 경계는 사실만 알린 뒤 같은 턴에서 계속합니다.
- 실행 폭주 차단기: 하네스를 잘못 짜도 기계를 태우지 못합니다. 한 런타임이 1분 안에 거듭 실패하면 잠시 실행을 멈추고 사람 문장으로 알립니다. 실패하는 두 런타임이 서로에게 요청을 넘기며 도는 경우에도 실제 실행은 분당 스물몇 회로 묶입니다. 성공은 세지 않으므로 바쁜 정상 작업은 영향받지 않습니다.
- 사용량 한도 기준을 하나로 모았습니다. 역할 풀 선택은 90%, 실제 실행 선택은 100% 로 갈려 있어서, 주간 사용량 90% 인 런타임이 설정 화면에서만 "한도 초과"로 지워졌습니다. 이제 한도가 실제로 소진됐을 때만 건너뜁니다.
- Science 0.1.31 을 함께 싣습니다: 프로젝트 폴더 화면 오른쪽 열이 통째로 잘리던 것, 연구가 멈춘 이유가 빈칸으로 나오던 것, 원고 화면을 PDF 처럼 보여 주기와 원고별 1단·2단 선택, 표 캡션과 여러 저자, 제출 점검 항목을 번호 목록으로, 오픈 웹·파일에서 전문 확보, 프로젝트 폴더 CSV 를 데이터 표로 가져오기.
- 넓은 표는 줄여서 끼우지 않고 가로로 돌립니다. 전에는 폭에 맞을 때까지 무한정 축소해 본문 9.7pt 에 표 4.2pt 까지 작아졌습니다.

This release binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d. Its public runtime asset `hephaestus-runtime-v1.2.44.tar.gz` is pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`. Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

## 1.2.9 — 2026-09-14

- Science 서비스: 표 캡션을 "표 2. 제목"·"<표 2> 제목"·"Table 2: title" 형식으로, 표 위·아래 어디서든 읽습니다. 캡션이 없으면 출력 보고에 경고를 남깁니다. 한국어 원고는 표·그림·참조 라벨을 표/그림/식/절 로 찍습니다(HTML·PDF·DOCX). 기본 조판은 1단이며 원고별로 2단을 고를 수 있습니다. 초록·참고문헌·감사의 글에는 절 번호를 붙이지 않습니다.
- Science 서비스: 원고 속 차트는 결속된 스펙을 지면 기준으로 다시 그립니다 — 이미지 속 제목을 빼고(캡션이 제목), 축·범례 글자를 인쇄 크기로. 차트 제목을 저장할 때 분석 계획 id 같은 내부 식별자와 출처 꼬리를 지웁니다.
- Science 서비스: 수식이 든 원고도 DOCX 를 만듭니다. 분수 안 첨자 같은 수식은 Word 수식으로 바뀌고, 바꾸지 못한 수식은 LaTeX 글자로 실리며 흠으로 표시됩니다(제출 번들은 흠 없는 빌드를 요구). 조판 경고가 붙은 PDF 도 내려받을 수 있고, 출력 기록에 실패·경고 사유를 사람 문장으로 보입니다.
- Science: 조판 미리보기는 210mm 종이를 화면 폭에 맞춰 축소해 PDF 와 같은 단 폭으로 보입니다. 편집한 차트 판도 데이터가 같으면 실행 계보를 이어받아 원고에 넣을 수 있고, Vega 차트는 검증 때 화면 없이 캡처합니다("지금 검증"). 원고 실패 칩과 "새 원고 시작" 단추가 진행 상태를 따르고, 프로젝트 폴더 화면 본문이 절반으로 잘리던 것을 고쳤습니다.
- Science·Work·One: 작업 블록 줄 규칙을 한 벌로 모았습니다(연속 생각 병합·이름 없는 도구 이벤트 제외·경로 축약). 방금 보낸 내 말풍선은 답이 오는 동안 화면 위쪽에 고정됩니다.
- Science 서비스: 규정 페이지·전문의 문자 집합을 판별하고(EUC-KR 등), 페이월 안내를 본문으로 받지 않으며, 같은 도구 거절이 반복되면 연구자에게 묻도록 안내합니다. 통계 엔진 1.11.0: 분석 결정 원장(decisionLog)과 선형·로지스틱 회귀의 HC3·부트스트랩·순열 동반. 제출 번들에 연구 디렉터 프롬프트 전문과 해시를 첨부합니다. 연구 디렉터 1.24.8.

This release binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d. Its public runtime asset `hephaestus-runtime-v1.2.44.tar.gz` is pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`. Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

## 1.2.8 — 2026-09-14

- Science 서비스: 제목·색·축을 고친 차트 판(v2…)도 데이터가 같으면 실행 계보를 이어받아 원고에 넣을 수 있습니다(전에는 편집된 판은 검증 자체가 불가능해 "원고 연결 불가"로 남았습니다). 데이터가 바뀐 판은 사람 문장으로 거절합니다.
- Science 서비스: Vega 차트는 검증할 때 채택된 캡처가 없으면 화면 없이(Vega→SVG→PNG, 1600px) 찍고 검증합니다 — 차트를 열 필요가 없습니다. 결과·그림 화면에 "지금 검증" 단추와 아직 안 되는 이유를 보여 줍니다.
- Science·Work·One: 작업 블록 줄 규칙을 한 벌(shared/turn-activity-rows.ts)로 모았습니다. 연속된 생각은 한 줄로 합쳐 누적 시간을 보이고, 이름 없는 도구 이벤트(런타임 상태 하트비트)는 도구 줄이 되지 않으며("도구 unknown" 제거), 도구 줄의 경로·명령은 사람이 읽는 한 줄로 줄입니다.
- Science: 원고 실패 칩은 새 턴이 돌면 "이어가는 중"으로 바뀌고 턴이 끝나면 다시 판정합니다. "새 원고 시작"은 작업 중 비활성입니다. 최근 대화 레일은 대화가 하나면 숨깁니다. "새 원고 시작" 모달이 화면 언어를 따릅니다.
- Science 서비스: 저널 규정 페이지와 전문의 문자 집합을 판별합니다(HTTP charset → meta → EUC-KR 재시도). 깨진 페이지는 거절하고 수동 입력 길을 엽니다. 페이월·로그인 안내는 본문으로 받지 않습니다. 같은 도구 거절이 한 턴에 세 번이면 재시도 대신 연구자에게 묻도록 안내하고, 청사진 거절 24종에 사람 문장을 붙였습니다(실패 문장 59종).

This release binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d. Its public runtime asset `hephaestus-runtime-v1.2.44.tar.gz` is pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`. Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

## 1.2.7 — 2026-09-14

- Science 서비스: 연구 루프 중에 모델을 바꾸면 다음 턴부터 새 모델로 이어집니다(전에는 에피소드 경계를 기다리다 루프 만기까지 적용되지 않았습니다). 안내에 적용 시점을 적고 "지금 적용"(현재 턴 중지 → 새 모델로 연구 계속)을 둡니다. 앱 재시작 뒤 재개도 바꾼 모델을 유지합니다.
- Science 서비스: 각주를 지원합니다 — 본문 [^key], 정의 줄 "[^key]: 본문". PDF 는 쪽 아래 가로줄 밑 각주, 미리보기는 본문 끝 각주 목록, DOCX 는 미주. 저자 국문(영문) 병기·소속 병기·교신저자·ORCID 를 지면에 찍습니다(render 도구 metadata.authors 의 nameLatin·affiliationsLatin·orcid).
- Science 서비스: 도구 실패마다 사람 문장과 다음 행동을 붙입니다(주장 원장·문헌·저널·가설 계열 24종, 나머지는 일반 문장). 코드 뒤의 해시·id 목록은 details 로 접습니다. 핵심 도구 69개 설명에 한국어 키워드를 넣어 한국어 도구 검색이 걸리게 합니다.
- Science: 멈춘 연구 루프에 이유와 다음 행동을 보여 줍니다(예산 소진·기한 만료·연구자 결정 대기·모델 없음·계약 변경·사용자 중지·앱 종료). 그림 표시 실패에 호스트 사유를 함께 적습니다.
- 연구 디렉터 계약(플러그인 1.24.5): 도구 지도(도구가 필요하면 먼저 검색, 여섯 묶음, 거절의 nextAction 을 따를 것)를 넣었습니다.
- Work: 컴퓨터 유즈 등 MCP 도구 연결이 실행 중 끊겨도 프록시가 같은 자리에서 다시 붙어 실행이 이어집니다(전엔 그 턴의 모든 호출이 "연결 안 됨"으로 실패).
- Work: 질문 카드의 답은 데스크탑·모바일·다른 창 어디서 보내도 같은 규칙으로 받고, 목표가 멈춘 이유(같은 결과 반복·대기 기한·예산 소진)를 사람 말과 다음 행동으로 보여 줍니다.
- Work·One: 실행 중에 모델을 바꾸면 언제 적용되는지(다음 메시지·재개부터)와 바로 바꾸는 방법(중지 후 다시 보내기)을 안내합니다. 앱 재시작 뒤 자동으로 이어지는 작업이 원래 모델로 이어갈 때, 그 사이 바꿔 둔 모델이 있으면 어떤 모델로 이어가는지 대화에 알립니다.

This release binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d. Its public runtime asset `hephaestus-runtime-v1.2.44.tar.gz` is pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`. Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

## 1.2.6 — 2026-09-14

- Science 서비스: 넓은 표를 두 단 지면에서 한 단에 눌러 넣지 않고 두 단에 걸치게 하고, "Table 1: …"·"**Table 2.** …" 캡션 줄을 표 캡션으로 읽습니다(전에는 "Table 1: Table 1"이 찍혔습니다). 캡션 없는 표는 자기 번호를 캡션으로 쓰지 않습니다.
- Science 서비스: 원고마다 1단 또는 2단 조판을 고를 수 있습니다. 화면의 "PDF 설정"과 render_science_manuscript 의 column_count 가 같은 값을 쓰며, 저널 프로파일 조판 위에 덮습니다.
- Science 서비스: 일반 렌더는 저널 결속과 무관하게 항상 "DRAFT — NOT FOR SUBMISSION" 표식이고, 워터마크 없는 PDF 는 검증을 통과한 제출 번들에서만 나온다는 규칙을 렌더 도구가 설명합니다(새 원고 id 는 원장·검증·내보내기를 새로).
- Science 서비스: 저널 정체성 확인 도구(confirm_journal_identity)와 그림 결속 사슬·원고 표식 문법 안내(1.2.5 에 실린 항목의 핀 갱신).
- Work: 자동 목표가 "변화 없음"을 숫자만 바꿔 반복하던 것을 3턴에서 멈추고, 프로토콜 토큰이 화면에 새지 않게 합니다. 사용자에게 묻는 회차는 목표 순환을 끝내고, One 은 답이 전송되지 않은 이유를 말합니다.
- 목표 계약: 게임·앱·UI 산출물은 그래픽 품질이 합격 기준입니다. 플레이스홀더 수준의 그래픽은 완료가 아니라 실패입니다(오너 결정).
- Work: 질문 카드의 답이 "만료된 질문"으로 버려지던 것을 고칩니다. 질문 뒤에 사용자 답이 없는 한 답을 받습니다(선택해도 전송되지 않던 문제). 질문을 낸 턴은 목표 연속 실행을 멈춰 답이 전송되게 합니다.
- Work: 컴퓨터 유즈 같은 MCP 도구 연결이 실행 중 끊기면 사람에게 한 번 알리고 앱 로그에 사유를 남기며, 모델은 반복 호출 대신 정리합니다. 채팅·프로젝트 기억란에 내부 표식이 보이던 것을 지웁니다.

This release binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d. Its public runtime asset `hephaestus-runtime-v1.2.44.tar.gz` is pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`. Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

## 1.2.5 — 2026-09-14

- Science 서비스: 저널 프로파일을 챗에서 만들 수 있게 합니다. 승인 정책이 저널 정체성을 자율 범위로 두고도 그 영수증을 만드는 도구가 없어 화면의 "투고 저널 설정" 단추로만 됐습니다. 새 도구가 자율 정책이면 바로 발급하고, 확인 정책이면 화면 경로를 오류에 적습니다. 프로파일 목록에 영수증을 함께 돌려줍니다.
- Science 서비스: 원고에 그림이 들어가는 길(아티팩트 검증 → 결속 → `{{figure:…}}` 표식)과 원고 마크다운 문법이 소스 주석에만 있어 연구 디렉터가 "캡처 미지원"으로 판단해 그림 0장으로 조판하던 문제를 도구 설명에 적어 고칩니다.
- Science 설치 안내의 "분자 시각화"에 도킹·동역학 시뮬레이션은 지원하지 않는다고 적습니다(연구자가 도킹까지 되는 줄 알았던 오해).
- 대시보드 역할 풀: 모델 목록이 비어 있을 때 그 이유를 적습니다. 코덱스는 로그인 전이라 모델 캐시가 없으면 목록이 아무 말 없이 비었습니다("gpt 6.0 안 보임"). 이제 "codex login 을 마치면 채워집니다"라고 알립니다.

This release binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d. Its public runtime asset `hephaestus-runtime-v1.2.44.tar.gz` is pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`. Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

## 1.2.4 — 2026-09-14

- Science 챗의 작업 블록이 도구 이름만 반복하던 문제를 고칩니다. 실행 기록에 "무엇에 썼는가" 한 줄(비밀 마스킹, 160자)을 함께 보내고 Science 화면이 그것을 씁니다. 인자 원문과 결과는 여전히 보내지 않습니다.
- 로컬 모델 도구 사용을 여러 번 반복해도 오류가 나지 않게 합니다. 파일 같은 로컬 MCP 서버의 연결 확인 제한을 3초에서 12초로 늘려 두 번째 실행부터 후보에서 빠지던 문제, 화면을 못 보는 모델이 브라우저 스크린샷을 반복하던 문제, 그런 실행에 캡처 산출을 요구해 정직한 답을 실패로 찍던 문제를 고쳤습니다.
- Work: 앱 재시작 뒤 목표 실행이 영구 막다른 길에 빠지던 문제, 쓰기 모드 샌드박스 거부 오진, 승인 문구, 이미지 역할 미반영, 기억 줄 영어 노출, 대시보드 역할 후보 단추 라벨을 고칩니다.
- Science 서비스: 가설을 기각하면 이후 모든 턴이 실패하던 막다른 길, 원고 조판 기본(두 단 10pt), 한글 PDF 글꼴, 재시작 복구를 고칩니다.
- Science 서비스: 주장 원장을 새 원고 판으로 다시 봉인할 때 옛 인용 목록을 물려받아 영원히 거부되던 문제(초안 워터마크가 안 벗겨짐), 한글·그리스 문자 소제목을 거부하던 검사, 저널 언어 요건(원고 언어가 저널과 다르면 제출 점검에서 알림)을 고칩니다.
- Work: 재개 때 판 번호를 잃던 문제, 샌드박스 종료를 권한 경계로 표시, 기억 줄을 읽을 때 현지화합니다.
- Work 쓰기 모드에서 open·osascript 같은 OS 런처로 샌드박스 밖 실행이 되던 것을 막고 승격 질문으로 돌립니다.

This release binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d. Its public runtime asset `hephaestus-runtime-v1.2.44.tar.gz` is pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`. Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

## 1.2.3 — 2026-09-13

- 로컬 비전 모델을 멀티모달로 등록합니다. Hugging Face 저장소에 비전 프로젝터(mmproj) 파일이 있으면 모델과 함께 받아 검증하고 llama-server에 붙입니다. 프로젝터가 붙은 모델만 이미지 입력·컴퓨터 유즈 스크린샷을 받고, 대시보드 멀티모달 자리에 올 수 있습니다. 능력 검사는 실제 이미지를 보내 답을 확인합니다.
- 로컬 모델 탐색 화면을 카드 대신 필터 있는 표로 바꾸고, 검색 중 깜빡임을 없애고, 추천을 원활·주의·위험 세 단계로 표시합니다.
- Science 원고의 기본 조판을 학회 논문 모양으로 바꿉니다(두 단 10pt, 절 제목 위계, 회색 초안 표식, 표 폭 맞춤). 저널 프로파일을 고르면 그 규칙이 우선합니다.

This release binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d. Its public runtime asset `hephaestus-runtime-v1.2.44.tar.gz` is pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`. Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

## 1.2.2 — 2026-09-13

- Science 연구 서비스(0.1.20)를 싣습니다. 서비스 코드는 이 앱 안에 묶여 나가므로 Science 확장만 갱신해서는 닿지 않던 수리들입니다: "연구 중지" 뒤 "연구 계속"이 영원히 거절되던 막다른 길, 자율 승인 정책이 결과 검토·후속 분석 계획·재시작 뒤 재개까지 덮음(사람이 누를 승인 없이 진행), 원고 청사진이 비교 논문 1편부터 만들어지고 서술적 종설도 비교 논문으로 인정, 후속 분석 계획으로 실행 단계 전환, 소스 구조 도구가 바이트 범위를 줘 인용 실패를 줄임, 옛 프로젝트 폴더 결속 자가 수리.
- 자동 도구 모드에서 요청이 URL·도메인·"브라우저로"를 직접 말하면 판정 없이 Agentlas 브라우저를 붙입니다.
- Work 실행이 파일을 만들었다고 말할 때 그 파일이 실제로 있는지 확인하고, 없으면 복구를 명시적으로 다시 요청합니다(Claude Code·Codex 런타임 둘 다).
- Science 원고 조립 관문이 비교논문이 한 편일 때 "정확히 그 단어 수"를 요구해 7개 절이 모두 준비된 원고를 거절하던 문제를 고칩니다(바닥은 코퍼스 하한의 절반, 얇은 코퍼스는 ±30% 범위).
- Science 원고 PDF에서 한글이 전부 빠지던 문제를 고칩니다. LaTeX 조판(tectonic)에 한글·한자·가나가 있으면 시스템 CJK 글꼴을 붙이고 띄어쓰기를 지킵니다.
- Science 앱을 다시 켠 뒤 이전 실행이 영원히 "취소 중"에 남아 새 요청이 막히던 문제를 고칩니다. 부팅 복구가 옛 배달 하나에서 멈추던 원인이었습니다.
- Science 원고 본문에서 `render_table_as_vega` 같은 밑줄 이름이 기울임으로 쪼개지던 문제와, 한글 기울임이 경고를 내던 문제를 고칩니다.

This release binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d. Its public runtime asset `hephaestus-runtime-v1.2.44.tar.gz` is pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`. Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

## 1.2.1 — 2026-09-13

- Antigravity(agy)에 사용자가 직접 등록한 MCP 서버와 같은 이름의 도구가 있으면 Agentlas가 agy 실행 전체를 거절하고 다른 런타임으로 넘어가던 문제를 고칩니다. 이제 사용자 항목은 그대로 두고 그 이름의 Agentlas 항목만 빼고 실행하며, 뺀 항목은 실행 상태에 적습니다.
- 모델 선택의 "엔진 설정 사용" 행이 무슨 모델인지 스스로 말합니다. "Claude Code 기본값 · Opus"처럼 CLI가 자기 설정 파일에 적어 둔 기본 모델을 붙이고, 한 번이라도 돌린 뒤에는 실제로 쓰인 모델 id(예: claude-opus-5)까지 보입니다. Claude Code는 모델 목록 명령이 없어 별칭(Opus·Fable)만 보낼 수 있고, 세대 번호는 실행 결과에서만 읽습니다.
- 작업공간 첫 화면을 1.2.0 이전의 프로젝트 목록 화면으로 되돌립니다. 1.2.0의 "문장을 적으면 프로젝트와 대화가 함께 준비되는" 흐름은 보낼 때마다 문장을 이름으로 한 새 프로젝트를 만들어 대시보드를 어지럽혔습니다(오너 결정 2026-09-13). 프로젝트를 먼저 고르거나 연결한 뒤 대화를 시작합니다.
- 프로젝트 만들기 화면의 "프로젝트 도구 · 제거" 버튼이 눌리지 않던 것을 고칩니다. 도구 행이 드래그용으로 포인터를 잡아 두어 버튼 클릭이 행에 삼켜졌습니다. 프로젝트 상세에서 도구를 저장한 직후 숨겨진 배경 칸이 카드로 되살아나던 것도 함께 고칩니다.
- 프로젝트 상세의 "Hub 추천" 버튼을 검정 바탕·흰 글자로 바꿔 눈에 띄게 합니다.
- 대시보드 "진행 중인 일" 카드의 프로젝트 이름이 길면 여러 줄로 커지던 것을 한 줄 말줄임으로 고정합니다.
- 설정의 "Agentlas Local · 연결" 버튼이 설정 화면 자신으로 가던 것을 로컬 모델 화면으로 가게 고칩니다.
- 로컬 모델 실행 엔진 설치가 실패하면 "완료하지 못함"만 보이던 것을 고쳐 사유를 함께 보여 줍니다(예: 엔진 검증용 내장 Node 사용 불가). 사유는 앱 로그에도 남고, 내장 Node 재검증 제한 시간을 60초로 늘립니다.
- 작업 결과 레일이 "…/Application Support/…" 처럼 공백이 든 경로의 파일을 "있던 자리에 없습니다"로 잘못 표시하고, 답변 본문에서는 그 경로가 "Application Support/…/파일"로 잘려 보이던 것을 고칩니다. 경로를 공백에서 끊어 읽던 문제로, Work가 새 프로젝트에 쓰는 기본 폴더가 바로 그 자리라 모든 새 프로젝트에서 일어났습니다. 이제 본문에는 파일 이름만, 레일에는 실제 파일이 보입니다.
- One에서 말로 등록한 자동화가 예약 시간이나 "지금 실행"에서 "저장된 실행 환경 설정이 올바르지 않아 사용자가 실행 환경을 직접 선택해야 합니다"로 멈추던 것을 고칩니다. One이 저장한 모델 선택에 든 역할 표식을 자동화 실행 계약이 몰라서 생긴 문제로, 이미 등록된 자동화도 그대로 다시 돕니다.

This release binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d. Its public runtime asset `hephaestus-runtime-v1.2.44.tar.gz` is pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`. Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

## 1.2.0 — 2026-09-13

- 로컬 모델이 Ollama 대신 앱이 직접 관리하는 llama.cpp 실행기로 바뀝니다. 사이드바의 로컬 모델 화면에서 Hugging Face 모델을 찾아 내려받고 검증한 뒤 바로 선택해 씁니다. 예전 Ollama 선택은 같은 모델이 설치돼 있으면 자동으로 옮겨집니다.
- 로컬 모델이 대화 용량을 넘기면 조용히 잘라내는 대신 먼저 재고, 선택적인 화면 제작 안내만 뺀 채 한 번 더 시도하고, 그래도 안 되면 정직하게 알립니다. "도구를 쓸 필요 없다"고 적은 요청이 도구 안내 때문에 실패하던 문제를 고칩니다.
- One에 말로 자동화를 시킬 수 있습니다. "매일 아침 9시에 오늘 할 일 물어봐 줘"처럼 적으면 일정이 등록되고, 같은 대화에서 시간을 바꾸거나 멈추고 다시 켤 수 있으며, 결과는 원래 대화로 한 번만 돌아옵니다. 팀을 꾸려 달라고 하면 단톡방까지 만들어 둡니다.
- 작업공간 첫 화면에서 바로 요청을 적으면 프로젝트와 대화가 함께 준비됩니다.
- 사이드바를 정리했습니다. 사이트 메뉴가 사라지고 에이전트 그룹(만들기·에이전트 관리·에이전트 업로드·에이전트 마켓·에이전트 그래프)으로 모입니다.
- 에이전트 마켓과 대시보드 카드에서 보안 등급과 싱글·멀티 글자를 걷어내고 우측상단 아이콘 하나로 종류를 표시합니다. 조직도의 멀티·싱글 탭이 클라우드 팀까지 올바르게 나뉩니다.
- 내장 브라우저가 진짜 브라우저처럼 얇아집니다. 저장된 로그인이 없으면 첫 화면 위에 작은 배너로 가져오기를 안내하고, 온보딩의 브라우저 가져오기 단계는 없어집니다. 비밀번호·연락처 자동 입력, 방문 기록, 큰 파일 다운로드가 작업 예산 안에서 동작합니다.
- 문서(PDF·DOCX·XLSX·PPTX·HWPX) 패널의 버전·해시·단계 설명을 걷어내고 한 줄 도구막대와 작은 메뉴로 통일했습니다. 편집 초안은 미리보기가 다시 떠도 보존됩니다.
- Science 화면을 개편했습니다. 연구분야 카드가 네 배 커지고, 연구일지·문헌·가설·실행·결과가 우측 패널에 열리며, 챗 헤더의 목록 아이콘으로 오갑니다. 원고 편집과 PDF·DOCX 출력, 이전 판 보존, 재시작 복원까지 이어집니다.
- 실행이 멈췄다가 이어질 때 정확한 확인 지점만 다시 쓰고, 승인 범위가 바뀐 도구는 예전 승인을 재사용하지 않습니다. 실행 정산과 비용 집계가 시도 단위로 정확해집니다.
- 모바일에서 데스크탑 화면을 실시간으로 보고 조작할 수 있는 원격 세션이 추가됩니다(설정 화면에서 시작).
- Grok·Cursor·Kimi·OpenCode 같은 ACP 런타임의 도구 호출이 화면과 집계에 두 번씩 잡히던 것을 고칩니다. 도구는 끝났을 때 한 번만 보고합니다.

This release binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d. Its public runtime asset `hephaestus-runtime-v1.2.44.tar.gz` is pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`. Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

## 1.1.17 — 2026-09-12

- Node가 없는 새 맥에서 CLI 연결이 막히던 것을 고칩니다. 앱이 터미널에 띄우는 로그인 명령이 시스템에 설치된 Node를 찾다가 실패했습니다. 이제 앱이 들고 다니는 검증된 Node를 그 명령에만 보이게 해서, 사용자의 셸 설정은 건드리지 않고 처음 켠 맥에서도 연결이 끝까지 진행됩니다.
- 프로젝트 화면에서 Hub 에이전트를 프로젝트에 바로 붙일 수 있습니다.

This release binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d. Its public runtime asset `hephaestus-runtime-v1.2.44.tar.gz` is pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`. Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

## 1.1.16 — 2026-09-12

- Antigravity(agy)로 도는 Science 연구가 시작조차 못 하던 두 가지를 고칩니다. 예전 실행이 공용 설정에 남긴 도구 항목 때문에, 그 도구를 쓰지도 않는 실행까지 통째로 거절되고 있었습니다. 이제 남은 항목은 실행하는 동안만 치워 두었다가 끝나면 되돌립니다. 또 Science가 지난 실행에 스스로 남긴 항목을 남의 것으로 오인해 자기 자신을 거절하던 문제도 고칩니다. 사용자가 직접 등록한 도구는 그대로 둡니다.
- 로컬 모델과 내 API 키로 도는 실행이 도구를 8번 주고받으면 거기서 끊기고 실행 전체가 버려지던 것을 고칩니다. 파일 하나 읽고 고치고 확인만 해도 서너 번이라 정상적인 작업이 실패로 처리되고 있었습니다. 이제는 횟수가 아니라 같은 도구를 같은 값으로 반복하는지로 판단합니다.

This release binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d. Its public runtime asset `hephaestus-runtime-v1.2.44.tar.gz` is pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`. Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

## 1.1.15 — 2026-09-11

- Antigravity(agy)를 설치해 두었는데도 Science와 Work에서 "Antigravity CLI를 찾지 못했습니다"라며 실행이 시작조차 되지 않던 문제를 고칩니다. 앱이 실행 직전에 확인하는 설치 위치가 실제로 실행할 때 쓰는 위치와 달라서, 띄우면 정상이었을 CLI를 미리 없다고 거절하고 있었습니다. 같은 확인을 거치는 다른 CLI 런타임도 함께 풀립니다.

This release binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d. Its public runtime asset `hephaestus-runtime-v1.2.44.tar.gz` is pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`. Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

## 1.1.14 — 2026-09-11

- Science 화면이 무엇을 물어도 앱이 설치된 확장 세 벌(약 199MB, 파일 900여 개)을 통째로 다시 읽어 지문을 계산하던 것을 멈춥니다. 물음 한 번에 아홉 번 돌던 검사라 그 시간 동안 앱 전체가 멈춰 있었습니다. 프로젝트 목록 조회가 108ms에서 6.6ms로, 최악값이 2.5초에서 8.6ms로 줄었습니다. 설치된 확장이 바뀌면 그 자리에서 다시 전부 검사합니다.
- 같은 판 번호의 낡은 확장 폴더가 남아 있으면 정식 발행본을 설치할 수 없고 "서명 키를 믿을 수 없다"는 엉뚱한 이유가 표시되던 문제를 고칩니다. 이제 먼저 있던 폴더가 아니라 내용으로 판단하며, 서로 다른 정품이 같은 판 번호를 주장할 때만 멈춥니다.
- Science에서 원고에 그림·표를 넣는 화면과 원고 편집기가 산출물마다 앱에 다시 묻던 것을 멈춥니다. 산출물 30개·그림 20개인 연구에서 화면 하나를 여는 데 150회가 넘던 왕복이 3회가 됩니다.
- Science에서 근거를 누르면 그 근거가 어느 인용에서 왔는지 앱에 한 번만 묻습니다. 예전에는 대화를 전부, 대화마다 말풍선을 전부 훑어서 연구가 길어질수록 계속 느려졌습니다.

This release binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d. Its public runtime asset `hephaestus-runtime-v1.2.44.tar.gz` is pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`. Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

## 1.1.13 — 2026-09-10

- 목표 분류 모델의 첫 후보가 시간 초과되어도 다음 오케스트레이터를 계속 시도합니다. 모든 분류 후보가 한도·인증·격리 문제로 실패해도 사용자 작업은 일반 실행으로 계속하며, 화면에서 모델 역할의 연결과 사용 한도를 확인하는 방법을 안내합니다.
- Goal 원문과 완료 기준을 임의 글자 수로 자르거나 거절하던 저장 제한을 제거하고, 종료된 Goal 결속과 계약이 남아 있으면 새 요청을 등록하기 전에 함께 정리합니다. 이미지·파일·폴더 등 첨부 단독 요청은 분류 장애로 표시하지 않고 일반 실행합니다.
- 지원 로그에 프롬프트나 스택을 남기지 않으면서 분류와 Goal 등록 중 어느 단계에서 실패했는지 구분합니다.
- One과 Work에서 장문 요청을 자르지 않으며, 첨부가 있는 요청은 임시 파일을 잃는 자동 후속 패스로 넘기지 않고 현재 실행에서 처리합니다.
- Science 내장 분석 플러그인(통계·천문·물리·지구·소재·고생물·비교유전체·경제)이 포장된 앱에서 이름만 같은 다른 폴더를 먼저 찾아 전부 실행 불가로 떨어지던 문제를 고칩니다.
- 목표가 끝나면 대화 화면이 그 사실을 즉시 받아 칩과 목표 토글을 정리합니다. 다른 대화에 갔다 와야 사라지던 문제를 고칩니다.

This release binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d. Its public runtime asset `hephaestus-runtime-v1.2.44.tar.gz` is pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`. Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

## 1.1.12 — 2026-09-10

- 1.1.11에서 남아 있던 미리보기 MCP 연결 검사의 Node 모드 누락을 수정합니다. 보조 프로그램 인자로 GUI가 시작되면 창과 데이터 초기화 전에 종료합니다.
- 업데이트 복구 상태에서도 단일 인스턴스 잠금을 획득해야 시작하며, 잠금 대기 중 기존 창을 반복해서 앞으로 가져오지 않습니다.
- 모바일 데몬에서 GUI 전용 브라우저 코드가 로딩되어 상태 조회와 연결 인계가 실패하던 문제를 수정합니다. 준비 시간 초과를 성공으로 표시하지 않으며, 소유권 인계와 재시도를 실제 데몬 상태에 맞춰 처리합니다.

This release binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d. Its public runtime asset `hephaestus-runtime-v1.2.44.tar.gz` is pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`. Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

## 1.1.11 — 2026-09-09

- Electron 실행 파일을 Node 자식으로 호출하는 모든 런타임 경로에 `ELECTRON_RUN_AS_NODE=1`을 강제해 도구 훅·키체인·프로바이더 실행 때 Agentlas 창이 반복해서 열리는 문제를 막습니다.
- 앱 시작마다 PID, 부모 PID, 안전하게 축약한 argv, Node 모드 여부를 `launches.log`에 기록해 재기동 원인을 확인할 수 있습니다.

This release binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d. Its public runtime asset `hephaestus-runtime-v1.2.44.tar.gz` is pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`. Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

## 1.1.10 — 2026-09-09

- 앱 구현 작업의 완료 기준에 실제 앱 실행, 화면 확인, 핵심 흐름 조작 결과를 포함합니다.
- 프로젝트에 연결한 에이전트는 자동으로 시작된 Goal의 첫 작업부터 팀 실행에 참여할 수 있습니다.
- 검증 근거가 부족하면 저장된 목표와 체크포인트를 바탕으로 후속 작업을 이어갑니다. 취소된 실행과 결과가 불확실한 작업은 자동으로 반복하지 않습니다.
- 개발 앱에서도 공식 Science 패키지를 다운로드하고 기존 릴리스 공개키로 서명을 검증합니다.

- One·Work의 실행 URL은 브라우저에서, 캡처·파일은 결과 보기에서 엽니다.
- Science 전용 릴리스 저장소 다운로드를 지원하며 기존 다운로드 경로도 유지합니다.

This release binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d. Its public runtime asset `hephaestus-runtime-v1.2.44.tar.gz` is pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`. Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

## 1.1.9 — 2026-09-08

### 느려서 못 쓰겠던 자리

- **대화가 길어질수록 앱이 무거워지던 것을 고쳤습니다.** 실행 하나에 활동 기록이 수천 줄까지
  쌓이는데 화면이 그걸 전부 그리고 있었고, 끝난 작업 블록이 접히지도 않아 그 줄들이 대화
  내내 남아 있었습니다. 이제 끝난 작업은 한 줄로 접히고, 펼쳐도 최근 것부터 보여 준 뒤
  "이전 N개 더 보기"로 이어집니다. 기록은 하나도 지우지 않습니다.

### 목표(Goal)

- **목표를 켜면 진행도 되고 닫히기도 합니다.** 목표를 켜면 번호만 찍히고 정작 그 목표의
  계약이 만들어지지 않아, 화면에는 목표 칩이 떠 있는데 닫을 것도 이어갈 것도 없는 상태가
  됐습니다. 이제 목표를 켜는 그 자리에서 계약도 함께 기록합니다.
- 목표가 취소로 끝났을 때 화면이 그 사실을 못 받아 칩이 계속 켜져 있던 것도 고쳤습니다.
- **오래 걸리는 작업이 일을 다 해놓고 "확인할 수 없음"으로 멈추던 것을 고쳤습니다.** 무엇을
  했는지 확인하는 쪽에 그 기록이 너무 길다는 이유로 잘려서 전달되고 있었고, 잘린 자리가
  하필 기록 한가운데라 아예 읽히지 않았습니다. 이제 기록이 아무리 길어도 요약과 함께
  온전히 전달되고, 명령의 **마지막 줄**(테스트 통과 여부 같은 결론)이 항상 포함됩니다.

### 대화 화면

- **모든 말풍선이 필요한 폭보다 12% 좁던 것을 고쳤습니다.** 짧은 글은 글자가 두 줄로
  쪼개지고 긴 문장은 한 줄이 더 흘렀습니다.
- **"건너뛰기"를 눌렀는데 적어 둔 답이 전송되던 것을 고쳤습니다.** 이제 적어 둔 답이 있으면
  단추가 "이 답 보내기"로 바뀝니다.
- 결과 목록이 없는 파일을 "아직 읽지 않았습니다"라고 말하거나, 실패한 명령이 만들려던 파일을
  결과물로 세거나, 읽은 내용이 화면에 도달하지 않던 것들을 고쳤습니다.
- 제품 메뉴에서 Science를 눌러도 아무 일이 없던 것, 지울 수 없는 항목이 이유 없이 안 눌리던
  것을 고쳤습니다.
- 한국어 화면에 영어로 남아 있던 문구들을 고치고, 다시 섞이지 않도록 기계로 훑습니다.

### 화면을 쓰기 어렵던 자리

- **키보드로 옮겨 다닐 때 지금 어디에 있는지 안 보이던 입력칸들을 고쳤습니다.** 화면 30개를
  훑어 남은 곳이 없게 했습니다.
- **마우스를 올려도 아무 반응이 없던 단추들**과, **회색인데 왜 못 누르는지 말해 주지 않던
  단추들**을 고쳤습니다.
- **Escape 로 닫히지 않던 창들과, 닫은 뒤 위치를 잃던 자리들**을 고쳤습니다. 화면을 덮는데
  닫는 방법이 아예 없던 창도 있었습니다.
- **사람이 읽을 말 대신 내부 표시가 그대로 뜨던 자리 26곳**을 사람의 말로 바꿨습니다.
- **읽어 오지 못했을 때 "없음"이라고 말하던 자리들**을 고쳤습니다. 프로젝트가 있는데
  "첫 프로젝트를 연결하세요"라고 하던 것이 그중 하나입니다.
- **보냈는데 시작되지 않으면 쓴 글이 사라지던 것**을 고쳤습니다. 이제 글을 되돌려 주고
  이유를 말합니다.
- 결제 승인을 묻는 창이 영어로만 뜨던 것, 좁은 창에서 이름이 잘리는데 전문을 볼 곳이
  없던 것도 고쳤습니다.

### Science

- 연구가 중간에 멈추면 다시 시작되지 않던 것, 논문 근거로 쓸 자료가 전부 거절되던 것,
  이미 받아 둔 자료 145건이 못 쓰이던 것을 고쳤습니다.
- "내용을 불러오는 중"이 끝나지 않던 화면들과, "CSV 가져오기"가 검증 중에서 멈추던 것을
  고쳤습니다. 파일 선택창이 안 열리는 환경을 위해 경로를 직접 넣는 길을 냈습니다.
- 사전 등록한 분석 계획의 잠금은 **그대로 둡니다.** 결과를 본 뒤 계획을 바꾸는 것을 막는
  장치이고, 실제로 그것을 우회하려던 수리를 되돌렸습니다.

This release binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d.
Its public runtime asset `hephaestus-runtime-v1.2.44.tar.gz` is pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`.
Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

## 1.1.8 — 2026-09-07

### Science — 연구가 스스로 굴러갑니다

- **처음 쓰는 사람도 연구를 시작할 수 있습니다.** Science 는 자기 모델 선택을 갖는데, 그것이
  "직전에 고른 것"으로만 구현돼 있어 한 번도 고른 적 없는 기계에서는 연구가 시작조차 되지
  않았습니다. 앱이 이미 찾아 둔 런타임으로 처음 한 번을 정하고, 그 뒤로는 연구자의 선택입니다.
- **승인해 둔 연구가 승인 앞에서 멈추지 않습니다.** 프로젝트는 기본으로 자율 진행 권한을
  갖는데, 도구 설명이 "여기서는 거부된다"고만 적고 그 권한을 말하지 않아, 연구가 열려 있는 문
  앞에서 사람을 기다렸습니다.
- **긴 연구 요청이 더 이상 시작 전에 죽지 않습니다.** 2,000자를 넘는 지시가 본문 검색 한도에
  걸려 모델이 돌기도 전에 턴이 끝났습니다.
- **프로젝트 이름이 질문 앞부분 잘라내기가 아니라 제목입니다.** 첫 문장에서 요청 어투를 걷고,
  길면 첫 절로 이름을 짓습니다.

### Science — 화면

- **모든 목적지가 같은 자리에서 시작합니다.** 본문 좌우 여백·읽는 폭·제목 크기가 화면마다
  달랐습니다(폭 760/820/860, 제목 25/26/28px). 하나로 맞췄습니다.
- **왼쪽 메뉴에서 결과물이 먼저 사라지지 않습니다.** 12개 중 넓은 창에서 10개만 보였고, 항상
  결과·원고·제출부터 잘렸습니다. 이제 전부 보이고, 좁은 창에서도 지금 보고 있는 화면은 늘
  표시됩니다.
- **데이터 표가 진짜 표가 됐습니다.** 100행씩 넘기던 표 대신 정렬·필터·열 조절이 되는
  가상 스크롤 표(Tabulator, MIT)를 씁니다. 결측과 수식형 셀 표기는 그대로입니다.
- 읽기 어려운 회색 글자(대비 미달) 61곳과 포커스가 안 보이던 입력 4곳을 고쳤습니다.

### 진단

- 실패 원문에서 비밀값을 가리는 규칙이 낱말 안쪽을 열쇠로 오인해 오류 코드를 지우고 있었습니다.
  그래서 자율 연구가 왜 멈췄는지 알 수 없었습니다.

This release binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d.
Its public runtime asset `hephaestus-runtime-v1.2.44.tar.gz` is pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`.
Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

## 1.1.7 — 2026-09-07

Includes the Science, Work, Graph, and Hub fixes below. Corrects the deep
light-curve analysis tool's documented column inputs and fits verified result
images inside the Science research panel. Release checks use authenticated
GitHub metadata requests. The 1.1.6 installer build was not published.

This release binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d.
Its public runtime asset `hephaestus-runtime-v1.2.44.tar.gz` is pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`.
Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

## 1.1.6 — 2026-09-07 (installer build not published)

Includes the Science, Work, Graph, and Hub fixes below. Corrects Windows path
handling in the packaged Science runtime check. The 1.1.5 installer build was
stopped before publication; existing installations continue through the normal
update feed when this release is available.

This release binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d.
Its public runtime asset `hephaestus-runtime-v1.2.44.tar.gz` is pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`.
Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

## 1.1.5 — 2026-09-07 (installer build not published)

Fixes Science startup when packaged runtime dependencies are missing. Desktop
now ships Sharp and Molstar with the Science services and verifies the final
archive's native image runtime before packaging can finish. Existing application
data stays in place; reinstalling a Science extension alone does not repair a
missing Desktop runtime dependency.
Existing Science installations can download suite updates from Settings.
The locked URI parser is updated to include its host-normalization security fixes.

Science manuscript exports follow the selected journal profile and share one
word-count scope with validation. Ordinary exports remain marked as drafts;
submission readiness requires the journal checks. Research continuation counts
the initial turn and preserves explicit stop and stalled-progress boundaries.
Evidence graph refreshes discard responses from a previously selected project.

Work uses One's execution timeline and result panel. The browser starts its
managed browser connection when needed. External native windows can be selected,
captured, and saved to the conversation; saved images remain after reopening it.
The desktop result panel reserves space beside the conversation and input box.

Graph provides separate refresh, resume, and fresh-run actions. Starting over
preserves the previous execution record and requires review of already completed
external actions; uncertain effects remain blocked until reconciled.

One Hub agents use the server-confirmed lease before joining the organization.
Purchase retries reuse the same account-bound request, and an installation retry
does not create another purchase. Existing active leases are reused.

Missing legacy test imports are hidden from the selectable worker roster while
retaining their identity and execution history. Agents with matching display
names are not merged automatically.

This release binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d.
Its public runtime asset `hephaestus-runtime-v1.2.44.tar.gz` is pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`.
Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

## 1.1.4 — 2026-09-06

Fixes startup after upgrading from 1.1.1 and restores Science installation
entries in Settings and the product menu. Existing conversations, projects,
and settings remain in the application data folder. If 1.1.3 is stuck on the
startup recovery screen, quit Agentlas and replace the application with the
1.1.4 installer; keep the existing application data folder.

This release binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d.
Its public runtime asset `hephaestus-runtime-v1.2.44.tar.gz` is pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`.
Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

## 1.1.3 — 2026-09-06

Withdrawn: upgrading an existing 1.1.1 database can prevent startup. Use 1.1.4
to recover without removing application data.

This release includes the One, Work, and Science improvements described in 1.1.2,
including Science's independent model selection and continued research runs,
Ollama setup navigation, and document navigation that fits narrow Work panels.
Linux packaging applies the AppImage relaunch guard when its launcher is created.

This release binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d.
Its public runtime asset `hephaestus-runtime-v1.2.44.tar.gz` is pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`.
Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

## 1.1.2 — 2026-09-06

This source update reconciles the newest Desktop, One, Work, and Science runtime
changes without treating local QA material as public release content. Release
artifacts and update feeds remain separate acceptance gates.

This release binds Agentlas OS v1.2.44 at 1f6d64374502cfd5f8581ad3c1fb18691ed61b1d.
Its public runtime asset `hephaestus-runtime-v1.2.44.tar.gz` is pinned at SHA-256 `795d1c294db662475d4eb0c7e4562ba0ca1e0f27d3b1da0f5e9c6e7cf627d83a`.
Source readiness does not prove a public installer or update feed; the Releases page stays the authority.

- Science has its own model selector in the chat composer and preserves that
  model throughout an active research run, independently of Work settings.
- Science continues approved research across successive turns until the study
  criteria are met, a stated budget is reached, or the user stops it. Progress
  checks pause stalled runs, and approved analysis plans can advance under the
  study's standing policy.
- Science preserves the selected research folder during execution and prevents
  late manuscript responses from replacing a different open project.
- Astronomy time-series results include method limits, analytic false-alarm
  bounds, period standard errors, and a deeper periodicity analysis option.
- Ollama's Connect button opens its local-model settings instead of doing nothing.
- PDF and presentation navigation no longer covers document content in narrow
  Work panels; slides refit after navigation changes.
- One keeps an attached image visible while a new conversation is created and
  renders the image separately from the accompanying chat text.
- One and Work preserve per-conversation execution identity across stop, retry,
  queued follow-up, and durable reload paths, preventing late events from an
  older run from replacing the active answer.
- A new direction sent during an interactive One or Work run is written to the
  durable queue before the old turn is interrupted, then starts in the same
  conversation as soon as that turn settles. Sequential automation and remote
  queues retain their prior non-interrupting behavior.
- Work accepts free-text answers with Enter, retains answers submitted while a
  run is settling, and sends each answer exactly once instead of treating it as
  a skipped choice.
- Generated images and document outputs remain Main-owned artifacts with
  preview, copy, download, missing-file reporting, and right-side result tabs;
  long documents stay out of the conversation body.
- Runtime traces redact operational credentials, write-capable team turns use a
  project lease, inactivity is measured from meaningful progress, and team
  completion requires concrete tool, artifact, or verification evidence.
- Planner, worker, verifier, and synthesis executions use isolated runtime
  sessions while retaining bounded mobile artifact pagination and local image
  evidence.
- Linux AppImage relaunches discard an inherited extraction root before locating
  the replacement payload, and Science extension packages accept the canonical
  release key through its compatibility identifier.

## 1.1.1 — 2026-09-03

This release binds Agentlas OS v1.2.40 at
0c29abdb9505df32b61522861a17bbc537de5263. Its public runtime asset
`hephaestus-runtime-v1.2.40.tar.gz` is pinned at SHA-256
`f07527e45fa6be4538898a60e05e5113a72d2de2c61e2e021c1163954c5ba8c2`.
Source readiness does not prove a public installer or update feed; the Releases
page stays the authority. This is a compatibility-focused Desktop update;
Agentlas Science remains an independently downloaded, signed product extension.

- macOS installation stages and verifies the new signed app before an atomic
  swap, preserves the existing user-data directory, and can restore the prior
  app if an interrupted install cannot be completed safely.
- Existing Desktop stores retain dependent SQLite triggers during schema repair,
  protecting saved sessions and automation state across the 1.1.0 to 1.1.1
  upgrade.
- Browser connections distinguish imported-cookie availability from a verified
  target-site session, so an X connection cannot show a misleading ready state.
- Graph controls stay within the usable viewport, automation attention and
  permission failures appear in the right-side detail rail, and long chat input
  grows with attachment support without breaking the compact composer layout.
- One and Work activity rows use a lighter, roomier hierarchy, while actionable
  graph controls remain visibly clickable and running failures stay attached to
  their execution row.
- Science installation state and discovery remain available through the signed
  extension flow without folding the Science application into the Desktop
  installer.
- Patched transitive dependencies remove the known `fast-uri`, `@xmldom/xmldom`,
  and `qs` audit findings present during release recovery.

## 1.1.0 — 2026-09-02

This release binds Agentlas OS v1.2.40 at
0c29abdb9505df32b61522861a17bbc537de5263. Its public runtime asset
`hephaestus-runtime-v1.2.40.tar.gz` is pinned at SHA-256
`f07527e45fa6be4538898a60e05e5113a72d2de2c61e2e021c1163954c5ba8c2`.
Source readiness does not prove a public installer or update feed; the Releases
page stays the authority.

- Science is now a first-class optional Desktop surface with a dedicated host,
  durable project and evidence state, and explicit install status.
- Desktop can download the signed Science 0.1.0 workspace and its Ketcher and
  Molstar renderer packs from the product settings flow. Each archive is
  restricted to the public release host, checked for its exact size and SHA-256,
  verified with the release-owned Ed25519 key policy, and activated atomically.
- Science runtime events enter a durable Main-owned outbox before the extension
  sees them, so a restart replays an exact delivery identity instead of losing
  or duplicating a Lab or tool event.
- The release package raises the Desktop store migration target to schema 107
  and pins the embedded Agentlas OS runtime to the exact v1.2.40 commit and
  published asset above.
- One now turns generated images, documents, video, audio, data, and other
  durable work products into Main-owned result records. Small media can render
  in the conversation, while long or multi-item output opens in the right-side
  result tabs instead of flooding the chat or pointing at an expired temp path.
- Natural-language intent can select installed plugin workflows, including
  Design, without asking people to memorize a plugin, MCP server, or tool name.
  The always-on plugin router stays bounded as the installed catalog grows.
- One and Work keep compact activity rows, explicit session attention, free-text
  question answers, contextual folder access, cancellable group execution, and
  durable runtime sessions across the supported Sol, Luna, Opus, and Sonnet paths.
- `agentlasd` is now an app-scoped internal host rather than an independent
  background product. It is bound to the exact Desktop parent PID, hands one
  Mobile Bridge listener to the live app, removes legacy login/headless jobs,
  and shuts down its local children when Desktop quits or crashes.

## 1.0.58 — 2026-09-01

This release binds Agentlas OS v1.2.38 at
fc310b5898b44f5a84034fb25f724321de450509. Its public runtime asset
`hephaestus-runtime-v1.2.38.tar.gz` is pinned at SHA-256
`a8819cfae2c7aaa7791763545414dc477b6df3aec87488ac3dea9cca9865e570`.
Source readiness does not prove a public installer or update feed; the Releases
page stays the authority.

- Sessions are a single newest-first list without Today/Yesterday buckets.
- One and organisation-agent clicks open the newest conversation owned by that
  identity, while group-chat selection clears the One-selected treatment.
- Other conversations can raise a small red attention dot on the Sessions tab
  without replacing or interrupting the active conversation.
- Thinking, shell, and tool activity use compact Codex-style rows, and completed
  work collapses behind a concise `Worked for` summary.
- Settings now keeps the engine files editor collapsed by default and loads the
  skills, host hooks, and adapter manifests only after the user expands it.
- The toggle exposes its expanded state and controlled panel to assistive
  technology while retaining the existing editor and save behavior.

## 1.0.57 — 2026-08-30

This release binds Agentlas OS v1.2.38 at
fc310b5898b44f5a84034fb25f724321de450509. Its public runtime asset
`hephaestus-runtime-v1.2.38.tar.gz` is pinned at SHA-256
`a8819cfae2c7aaa7791763545414dc477b6df3aec87488ac3dea9cca9865e570`.
Source readiness does not prove a public installer or update feed; the Releases
page stays the authority.

- Missing imported agent source folders now remain visible as recoverable state,
  while agent-file actions preserve the exact source boundary and failure cause.
- One carries approval, cancellation, and tool-failure causes through live rows
  and replay, and team preflight keeps expiry and stale acknowledgements bounded.
- Startup navigation and release packaging retain typed outcomes and verify the
  exact embedded runtime and host-hook manifests.

## 1.0.56 — 2026-08-30

This release binds Agentlas OS v1.2.37 at
2b169ba44742735d1ce7f550fefee071b70324fc. Its public runtime asset
`hephaestus-runtime-v1.2.37.tar.gz` is pinned at SHA-256
`50caf78a9c028fcf088039dd862753c25fbb9bed19df9fa248502b442dc306a6`.
Source readiness does not prove a public installer or update feed; the Releases
page stays the authority.

- Model omission now says `Use engine setting` only for runtimes that actually
  own that decision. Reasoning effort has its own `Default effort` label instead
  of borrowing model or subscription copy.
- BYOK, local runtimes, and Agentlas serving never offer an invented subscription
  or provider default. They require a real model such as Agentlas Light, while a
  malformed legacy selection is shown honestly as `Model not specified`.
- The same contract now covers Dashboard role pools, One composer and settings,
  New Agent creation, automation pins, and recorded run history.

## 1.0.55 — 2026-08-30

This release binds Agentlas OS v1.2.37 at
2b169ba44742735d1ce7f550fefee071b70324fc. Its public runtime asset
`hephaestus-runtime-v1.2.37.tar.gz` is pinned at SHA-256
`50caf78a9c028fcf088039dd862753c25fbb9bed19df9fa248502b442dc306a6`.
Source readiness does not prove a public installer or update feed; the Releases
page stays the authority.

- Dashboard role defaults now combine provider identity and model selection in
  one logo-backed picker. Model, provider, and fallback priority stay readable
  in a compact row, while effort remains the only separate control.
- The open model menu follows the same one-line logo, model, and provider
  hierarchy as the shared model catalog, with keyboard selection, long-name
  truncation, and narrow-window reflow preserved.

## 1.0.54 — 2026-08-30

This release binds Agentlas OS v1.2.37 at
2b169ba44742735d1ce7f550fefee071b70324fc. Its public runtime asset
`hephaestus-runtime-v1.2.37.tar.gz` is pinned at SHA-256
`50caf78a9c028fcf088039dd862753c25fbb9bed19df9fa248502b442dc306a6`.
Source readiness does not prove a public installer or update feed; the Releases
page stays the authority.

- Dashboard and automation runtime controls now show provider and engine as a
  read-only identity, while model and effort are the deliberate choices. Exact
  automation pins are visible in the flow and run history, and do not mutate the
  Worker role pool.
- One keeps the New Agent draft behind a nested existing-agent picker until an
  explicit confirmation. Canonical Browser binding collapses keyless Playwright
  duplicates without granting custom servers the authenticated CDP, Telegram
  transfer stays bounded, and growth proposal/completed/undo states are clear.
- Graph exports now recursively template named secrets, block opaque nested
  credentials, bind both graph and manifest digests, and preserve every MCP
  node's ordered `requiredBy` set.
- The production Surface renderer remains unavailable outside explicit QA, while
  installer process matching and capability prefix matching stay fail-safe. Public
  package commands no longer advertise private-only targets.

## 1.0.53 — 2026-08-29

This release binds Agentlas OS v1.2.37 at
2b169ba44742735d1ce7f550fefee071b70324fc. Its public runtime asset
`hephaestus-runtime-v1.2.37.tar.gz` is pinned at SHA-256
`50caf78a9c028fcf088039dd862753c25fbb9bed19df9fa248502b442dc306a6`.
Source readiness does not prove a public installer or update feed; the Releases
page stays the authority.

- The dashboard now reads, writes, and reloads the durable multimodal role.
  Its image-generation picker contains only executable Codex and Antigravity
  adapters; video and API providers remain in Settings > Multimodal.
- Existing role databases are widened transactionally without losing rows, and
  an empty multimodal slot no longer inherits an unrelated chat runtime.
- A role-selected image engine is no longer silently replaced by another
  provider after failure, and `generate_image` is offered only while the
  assigned CLI is still present.
- Agent growth cards now label approval-waiting proposals separately from
  low-risk changes that were already applied automatically. Both states show
  the rollback safety, and the latter uses an explicit “Undo this change” action.
- Live Work and One previews now keep a ready cross-origin loopback surface
  live: native/stream status remains authoritative, while the fallback liveness
  probe runs only same-origin so CORP cannot masquerade as server failure.
- The stable macOS installer now distinguishes the GUI main from Electron-as-Node
  MCP and daemon helpers, ignoring only an exact `ELECTRON_RUN_AS_NODE=1` token
  while keeping unverified processes as install blockers.
- Public package scripts no longer advertise unshipped private-test or smoke
  commands whose required files are not shipped.
- Dashboard runtime rows now show provider and engine as read-only identity,
  with model and effort as the only controls while preserving ordering,
  fallback, and multimodal role behavior.
- Automation headers expose a direct “모델 변경” action and distinguish role
  defaults (pool priority and fallback) from exact automation pins, which stop
  rather than silently switching providers.
- Automation model editing now keeps provider and engine as read-only identity,
  changes only the pinned model and effort, and shows the recorded model and
  default effort in run history without changing the role pool.
- One’s existing-agent picker now stays nested over the New Agent draft: a row
  only selects a candidate, and an explicit confirmation performs the add.
- Canonical Agentlas Browser binding now collapses keyless Playwright duplicates
  before health probing, while explicit custom profiles and environment remain
  independent.
- Antigravity runs now remove only stale Agentlas-owned keyless Playwright
  proxies when the authenticated Browser is requested, so an old empty-profile
  Chromium cannot survive in the global MCP registry across Desktop restarts.
- Telegram Connect can explicitly import a Terminal-created binding into the
  Desktop Keychain after polling has stopped. It accepts only the exact private
  token file and matching fingerprint, never overwrites a different secret,
  and removes the file only after Keychain readback and database recovery.
- The raw Surface renderer remains available to explicit QA builds, but normal
  production builds now return Not Found for its direct URL instead of exposing
  the manifest editor to signed-in customers.
- The dashboard organization tree now marks disconnected local sources and does
  not report an already-absent source folder as a failed removal.
- One now offers a generic read-only review for fresh automation/project alerts,
  honors rejected or acknowledged run outcomes, and keeps each prepared
  confirmation bound to the exact detector receipt without exposing private facts.

## 1.0.52 — 2026-08-29

This release binds Agentlas OS v1.2.37 at
2b169ba44742735d1ce7f550fefee071b70324fc. Its public runtime asset
`hephaestus-runtime-v1.2.37.tar.gz` is pinned at SHA-256
`50caf78a9c028fcf088039dd862753c25fbb9bed19df9fa248502b442dc306a6`.
Source readiness does not prove a public installer or update feed; the Releases
page stays the authority.

- Packaged startup no longer asks Electron's ASAR shim to synthesize deprecated
  `fs.Stats` objects. Built-in plugin releases are materialized from their real
  unpacked files so mode, digest, and symlink checks remain exact, while renderer
  routing uses ASAR-native directory entries.
- The isolated macOS candidate command now fetches the pinned private Node
  runtime before packaging, so a stale runtime from another architecture cannot
  make an otherwise valid local candidate fail nondeterministically.

## 1.0.51 — 2026-08-29

This release binds Agentlas OS v1.2.37 at
2b169ba44742735d1ce7f550fefee071b70324fc. Its public runtime asset
`hephaestus-runtime-v1.2.37.tar.gz` is pinned at SHA-256
`50caf78a9c028fcf088039dd862753c25fbb9bed19df9fa248502b442dc306a6`.
Source readiness does not prove a public installer or update feed; the Releases
page stays the authority.

- The dashboard now recognizes Agentlas OS's canonical
  `skipped / already_applied_recently` journal as current only when the marker
  also proves an exact current/latest version match. Other skipped or
  uncomparable states remain unknown instead of being reported as healthy.

## 1.0.50 — 2026-08-29

This release binds Agentlas OS v1.2.37 at
2b169ba44742735d1ce7f550fefee071b70324fc. Its public runtime asset
`hephaestus-runtime-v1.2.37.tar.gz` is pinned at SHA-256
`50caf78a9c028fcf088039dd862753c25fbb9bed19df9fa248502b442dc306a6`.
The dashboard now shows locally observed model/effort usage for each
orchestrator and worker invocation. Provider quota windows remain account-level
because Codex and Claude do not expose per-model quota percentages.
Source readiness does not prove a public installer or update feed; the Releases
page stays the authority.

- Exact applied effort is recorded on chat and task-force invocation receipts,
  including runner-clamped values such as Codex Spark `max` → `xhigh`.
- Legacy receipts recover effort only from their matching runtime-selection
  receipt; no model name is used to guess a value.
- Switching models clears an effort that the new model does not advertise, and
  stale cached selections render as the model default instead of an impossible
  executable pair.

## 1.0.49 — 2026-08-29

This release binds Agentlas OS v1.2.37 at
2b169ba44742735d1ce7f550fefee071b70324fc. Its public runtime asset
`hephaestus-runtime-v1.2.37.tar.gz` is pinned at SHA-256
`50caf78a9c028fcf088039dd862753c25fbb9bed19df9fa248502b442dc306a6`.
Source readiness does not prove a public installer or update feed; the Releases
page stays the authority.

- One, Work, automation, settings, workspace, browser, and Mobile actions now
  change visible state only after the exact Desktop receipt or authoritative
  readback agrees with what the person selected. Ambiguous response loss keeps
  the recoverable draft or action identity instead of claiming success or
  inviting a duplicate run.
- Mobile-created Work keeps the exact Task/chat and runtime binding through
  transport ambiguity, while remote terminal dispatch, approval, cancellation,
  and control transfer reuse one action key until Desktop confirms the result.
- Bundled plugins are staged as complete exact releases and swapped atomically.
  Removed bundle files disappear, explicit host state survives, concurrent
  installers serialize, and a failed partial update cannot advertise the new
  plugin version as current.

## 1.0.48 — 2026-08-28

This release binds Agentlas OS v1.2.34 at 2f344a6fafdd96c1130c611c4817bf50e3dce773.
Source readiness does not prove a public installer or update feed; the
Releases page stays the authority.

- One search results now reopen the exact conversation, team confirmations
  stay handled after leaving and returning, and completed replies are committed
  before the UI announces that a run is done.
- Desktop, Mobile, and Graph actions now keep their durable run IDs, steering,
  unread state, final evidence, and failure boundaries aligned across restart
  and reconnect paths.
- The shared SQLite store no longer removes or truncates live WAL/SHM files,
  and shutdown, checkpoint, schema migration, and window-reopen paths are
  ordered so a completed action is not lost to a competing lifecycle event.

## 1.0.47 — 2026-08-27

Bundled runtime: Agentlas OS v1.2.29 (f3722c6c3bcc709103ce304fc94fb09f1ace44db).
Source readiness does not prove a public installer or update feed; the
Releases page stays the authority.

- MCP tool results now render as bounded text, status, data, link/file, inline
  image/video/audio, and embedded-resource previews across Work and One.
- Result-media settings let people control which photos, videos, and audio
  appear in sidebars while chat output remains visible.
- Automation, graph, and runtime recovery keep saved model/role pins, fallback
  stages, failure reasons, and host run evidence aligned.

## 1.0.46 — 2026-08-27

Bundled runtime: Agentlas OS v1.2.29 (f3722c6c3bcc709103ce304fc94fb09f1ace44db).
Source readiness does not prove a public installer or update feed; the
Releases page stays the authority.

- An app that will not open now shows a way out, even when nothing can describe
  it. A recovery screen existed for exactly this, but it gave up the moment a
  model could not be reached — which is what a signed-out launch looks like, and
  an offline one, and a usage limit. Measured on one machine: a startup failure
  left a window with no words and no buttons for thirty-five minutes, until a
  person launched the app again by hand. The things that can be done — try
  again, clear the app's own temporary files, open the data folder — were
  already decided in code and need no model, so they are now offered as they
  are. The screen also says the conversations, agents, and settings are
  untouched, because that is what someone staring at an app that will not open
  is actually afraid of.

## 1.0.45 — 2026-08-27

Bundled runtime: Agentlas OS v1.2.29 (f3722c6c3bcc709103ce304fc94fb09f1ace44db).
Source readiness does not prove a public installer or update feed; the
Releases page stays the authority.

- An app left open no longer goes quiet, and stops taking its updates with it.
  Measured on one machine: four hours without a single line written, the process
  alive but no longer recognised as an application, and update checks stopped —
  so it sat on an old version with a fix already waiting for it. None of it was
  visible, because the record that exists to show such things was the thing that
  had stopped. Three ways it could happen are closed: the size ceiling is now
  checked as lines are written rather than only at startup, a dropped handle is
  reopened instead of silencing the rest of the session, and a log removed out
  from under a live handle is noticed instead of swallowing every line after it.

## 1.0.44 — 2026-08-26

Bundled runtime: Agentlas OS v1.2.29 (f3722c6c3bcc709103ce304fc94fb09f1ace44db).
Source readiness does not prove a public installer or update feed; the
Releases page stays the authority.

- A message that was delivered is no longer marked as failed. A teammate's full
  answer sat on screen while the line carrying it — and the line that had asked
  for it — both read "Delivery failed". The run had failed, but much later and
  for an unrelated reason: the final step ran into the model's usage limit. That
  ending rose to the whole exchange, so everything inside it was painted as
  failed, including what had plainly arrived. Arrival does not reverse: a
  teammate speaking is the evidence that the work reached them and came back.
  A request that never got an answer still says so.

## 1.0.43 — 2026-08-26

Bundled runtime: Agentlas OS v1.2.29 (f3722c6c3bcc709103ce304fc94fb09f1ace44db).
Source readiness does not prove a public installer or update feed; the
Releases page stays the authority.

- Improving an agent no longer kills what it learned. A chip only attached to
  the exact build it was measured on, so publishing a fix meant promotion,
  collection, export, cloud sync, and attachment all stopped at once — and
  renaming an agent did the same, because the record was keyed by the name.
  A chip now belongs to the agent, and the build it was measured on is kept as
  a note rather than a gate.
- Experience that had already split apart is put back together. Because the
  draft was also found by the build number, republishing quietly started a
  second draft: older experience stayed in the old one while new experience
  went to the new one, and the same memories were collected again from scratch
  — so you were asked to review chips you had already approved. The drafts are
  merged, keeping the one you actually worked in, and nothing is deleted.
- Learning that belonged to nobody is returned to the team. When an org-chart
  position had no agent behind it, what was learned there was filed under the
  position itself, where no agent could ever read it back. Those entries move
  to the team's shared memory, and personal entries are left alone.
- An agent and a team that share a name are both shown again, instead of both
  being hidden. The same agent no longer appears twice on the phone after a
  republish.
- Removing an agent works again. Deletion was refused outright in six places,
  including two paths that only ran while undoing a failed install.
- Removing a Telegram connection no longer destroys the bot's token along with
  it, so the bot can be reconnected instead of rebuilt.
- Skills are named by their folder on every path, and a skill still holding
  the scaffold's blank slots is refused instead of shipped.
- Teams carry their kind in their own identity, and every member of a team now
  has one of its own — so what a member learns accrues to that member.
- Identity is never written into your own agent folder. Doing so changed files
  the updater checks, which would have blocked the next update outright.
- Upgrading from a very old install is proven, not assumed: a database from
  v0.7.0 is carried all the way forward with every seeded row intact.

## 1.0.42 — 2026-08-26

Bundled runtime: Agentlas OS v1.2.29 (f3722c6c3bcc709103ce304fc94fb09f1ace44db).
Source readiness does not prove a public installer or update feed; the
Releases page stays the authority.

- Borrowed public agents run again. Preparing a borrowed teammate refused every
  public listing because the stored seal number no longer matched a fresh
  recount — the contents were identical, only the number differed — so a paid
  seat opened onto nothing. Identity is still checked; the recount is now
  recorded instead of blocking.
- The bundled engine moves thirteen versions forward, from v1.2.16 to v1.2.29.
  The Desktop ships the engine inside itself, so work that landed in the engine
  over the past days could not reach anyone here until this pin moved: staffing
  now shortlists four candidates instead of eight (the right one was inside the
  top four in 97.4% of measured cases), a role can be searched with several
  phrasings at once, tools can be found in two steps instead of loading every
  schema, and a Korean role name no longer collapses into an empty concept that
  wiped out every candidate. Signing in is one command, and a command run while
  signed out opens the sign-in window instead of failing.
- The model you chose is the model that runs. Work was handed to a model picker
  that could reach for anything installed on the machine, so setting the
  orchestrator, One, and every seat to one model still left it choosing
  something else — and when that something else had run out of its weekly
  allowance, the run stopped. The picker now chooses only from what you put in
  that seat. A machine that has not assigned roles yet is left alone, since
  narrowing an unset list would leave nothing to run.
- A teammate's answer is no longer thrown away by the last step. When a
  borrowed teammate replied and the final summary then hit its model's usage
  limit, the whole turn was marked failed while the replies sat there on
  screen. Teammate runs already continued once on another live model when
  theirs was blocked; the summary now does the same. A pinned or benchmark run
  still stops rather than substituting anything, and when nothing else is live
  it stops instead of asking the same blocked model twice.
- Running into a usage limit says so in plain words — which model stopped, what
  to do about it, and that replies already delivered are still above — instead
  of passing through the provider's English sentence next to an internal id.
  The reset time in the original text is kept.

## 1.0.41 — 2026-08-26

Bundled runtime: Agentlas OS v1.2.16 (6d0d7e7eafaa96ebbed92e1a2223b01f13eed245).
Source readiness does not prove a public installer or update feed; the
Releases page stays the authority.

- A group chat with a borrowed teammate is no longer turned away before it
  starts. Seating an agent you borrowed from the Hub used to leave it out of the
  run; that was fixed, but two later points still refused the whole roster for
  not being locally installed, so those rooms stopped starting at all — five
  sends across three rooms produced zero runs while a local-only room ran fine.
  A borrowed teammate is called by name rather than installed, so it has no
  installed version to pin and no installed identity to invent. Both points now
  ask whether the roster is the one this app itself built, instead of whether
  every seat is a local install. Measured on a live machine: the run now starts
  and works for as long as the local part of it takes. It then still stops at
  the borrow call itself, because every leased listing on the test account
  answers that its exact release is not eligible to run — that is on the Hub
  side, reproduces without this app, and no Desktop version can fix it. So this
  release removes the Desktop wall, not the whole one.
- One team: the people you brought in are not asked for twice. Adding a
  teammate asked for the name and character on one screen and then again on
  the next, and those extra fields squeezed the candidate list into a strip too
  narrow to choose from. The button offering to swap who holds a seat reopened
  the same dialog instead of doing anything.
- Panels and sheets move instead of snapping. Eighteen places that appeared and
  disappeared instantly now slide, with dragging exempt so the divider still
  tracks the pointer exactly, and motion reduced to nothing when the system
  asks for that.
- One: a turn that never got an answer now says so instead of sitting in
  progress forever, a seat someone left is actually emptied, and the preview
  window names what is really running rather than claiming to be a phone
  simulator.
- Seats and conversations are separate now. Replacing who sits in a seat, or
  removing an agent, keeps the conversation that belongs to that seat.

## 1.0.40 — 2026-08-25

Bundled runtime: Agentlas OS v1.2.16 (6d0d7e7eafaa96ebbed92e1a2223b01f13eed245).
Source readiness does not prove a public installer or update feed; the
Releases page stays the authority.

- Remote access no longer drops every time the website ships. The relay that
  carries your phone through to this Desktop used to live inside the website
  process, so each website deploy closed it and every connected phone fell
  off. The relay is now its own service, and the Desktop asks the server where
  it lives instead of assuming — so it can move later without another update.
  If the server cannot answer, the Desktop keeps using the address it already
  had, and phones already paired follow along without scanning anything again.
- One: eight defects found by walking the product as a user. Activity now
  shows what actually happened rather than a generic line, the bottom sheet
  stops covering the composer, creating an agent no longer loses a field you
  filled in, and the org chart stops collapsing when a member has no title.

## 1.0.39 — 2026-08-25

Bundled runtime: Agentlas OS v1.2.16 (6d0d7e7eafaa96ebbed92e1a2223b01f13eed245).
Source readiness does not prove a public installer or update feed; the
Releases page stays the authority.

- Sessions can now be opened side by side, up to four. Each pane is a whole
  conversation: it has its own composer and its own outputs sidebar, and the
  point where the panes meet drags to resize both directions at once.
- Every place the app asks you to choose — tool approval, browser actions,
  One's decisions, questions during a run, an agent's own question — now uses
  one card with the same shape. Choices stack vertically with a one-line
  explanation each, instead of a row of buttons whose names had to carry the
  whole meaning.
- The outputs panel no longer opens itself. It used to open whenever a run
  produced anything and then remember that, so every later conversation started
  with half the window taken by an empty panel. Opened width is now half what it
  was, and its tabs appear one per real output instead of four fixed ones.
- A report an agent writes is rendered as a document, not a chat bubble, and can
  be taken away as Markdown or PDF. Whether something is a report is the agent's
  own call, not a guess made from how the text is shaped.
- Group chats call their members again. A room with three people would answer
  with One alone, because the roster only looked at per-turn mentions and never
  at the room itself, because a team package was always skipped, and because one
  member who could not come discarded the whole roster. All three are fixed, and
  a member who cannot come is now named with the reason.
- One unreadable stored proposal used to kill team staffing outright, with no
  way out. Unreadable entries are now dropped one by one and the rest survive.
- Packages imported from a temporary folder are refused. Repeated test runs had
  filled the library with 60 copies of the same studio, each from a folder that
  no longer exists.
- Two screens that existed but could not be reached — the prompt store and the
  startup studio — now have a way in, and the app's slash commands work.

## 1.0.38 — 2026-08-24

Bundled runtime: Agentlas OS v1.2.16 (6d0d7e7eafaa96ebbed92e1a2223b01f13eed245).
Source readiness does not prove a public installer or update feed; the
Releases page stays the authority.

- What you type to One was unreadable: dark text on the dark bubble. The bubble
  flipped one colour token to a light value, but the message body is painted
  through a different token that is resolved once at the top of the page, so it
  kept the dark value. Measured on the shipped 1.0.37 itself: body text came out
  as rgb(0,21,25) on a rgb(23,23,25) bubble; it is now rgb(247,248,250).
- Conversations stopped disappearing when you reopen One. Team conversations
  were left out of the recent list on the assumption that a separate team list
  would show them, and that screen was never built — so those conversations had
  no way back. One also always opened on an empty home. It now lists team
  conversations too and returns to the conversation you were last in, across
  quitting the app or visiting another screen. "New conversation" still starts
  fresh, and a conversation that no longer exists is forgotten instead of
  reopened.
- Updating from a much older version no longer fails partway. The step that
  moves chats onto seats named columns that did not exist yet in those older
  databases, and stopped the whole update.
- Signing out now disconnects phones that are already connected. A phone
  authenticates once, when it connects, so signing out previously left an open
  connection able to keep sending commands. Pairings are kept, so signing back
  in restores them.

## 1.0.37 — 2026-08-24

Bundled runtime: Agentlas OS v1.2.16 (6d0d7e7eafaa96ebbed92e1a2223b01f13eed245).
Source readiness does not prove a public installer or update feed; the
Releases page stays the authority.

- On a Mac without Node.js installed, connecting a CLI ended at "npm was not
  found on this system" — a dead end with nothing the person could do about it.
  The app now carries its own verified Node and npm on macOS as it already did
  on Windows, and installed CLIs can find it when they run. Three of them start
  with a line that looks up Node in your PATH, so installing without that was
  not really installing.
- Dark mode is turned off. Colours in this app are written directly into each
  screen rather than through a theme, so dark mode left text the same colour as
  the box behind it in many places. The theme picker in Settings is hidden too,
  rather than left as a button that does nothing.
- On Windows, "sign in again" did nothing when pressed. The code that opens a
  terminal reported success the moment it asked, before knowing whether a window
  actually appeared, and swallowed the failure. It now checks first, and shows
  the reason and a command you can type yourself when it cannot.
- Deleting a bot no longer deletes the conversations you had with it. Chats were
  tied to the bot with a rule that removed them together.
- Three Agentlas-served models are available to people without their own CLI,
  and creating, seating, and editing a teammate now use the same window.
- A finished run no longer hides why it failed when it collapses, a saved
  picture shows up again, a run waiting its turn no longer claims to be working,
  and the first screen no longer says "1 members".
- Vendor logos appear in the model list, results no longer arrive as an empty
  card, and the app follows your system language when you have not picked one.
- One conversations stopped disappearing from the home screen. The screen asked
  for the 40 most recent chats of any kind and then kept only the One ones, so a
  busy Work day pushed One conversations out of the window entirely — they were
  never deleted, just never fetched. Measured on one machine: 20 One
  conversations existed and 10 reached the screen. Three screens asked this way;
  all three now ask the database for One conversations directly. One of them
  created a brand new conversation when it failed to find an existing one.
- A background session started from One is now part of One. It inherited nothing,
  and a chat with no surface silently counts as Work, so answering its approval
  request took you to Work.
- A question the bot never filled in is no longer shown. We teach bots to ask
  using a blank form; one submitted the form as-is, and nothing rejected it, so
  "Question text ending with ?" sat in the approval inbox for twelve days where
  it could not be answered or dismissed. Real questions are untouched.
- Merging two copies of the same bot no longer seats it twice in One Team.
- The approval banner no longer sits under the window controls at the top of the
  window; every other surface already reserved that strip.

## 1.0.36 — 2026-08-23

Bundled runtime: Agentlas OS v1.2.16 (6d0d7e7eafaa96ebbed92e1a2223b01f13eed245).
Source readiness does not prove a public installer or update feed; the
Releases page stays the authority.

- Briefing settings are readable again, panels are sized to their contents, and
  the package size limit moved from 10 MB to 30 MB.

## 1.0.35 — 2026-08-23

Bundled runtime: Agentlas OS v1.2.16 (6d0d7e7eafaa96ebbed92e1a2223b01f13eed245).
Source readiness does not prove a public installer or update feed; the
Releases page stays the authority.

- You can now choose a character when you seat an agent in One Team, and change
  a teammate's name and picture later from the same window you used to create
  one. Previously the picture was decided for you and there was no way to change
  it afterwards.
- Team packages no longer scatter their internal roles (orchestrator, memory
  curator, and so on) through the "add agent" list as if each were a hireable
  person. A team joins as a team.
- The same imported agent no longer piles up as dozens of identical rows. Copies
  whose source folder is gone are now recognised as the same agent and merged.
- Your own messages are readable again: the dark chat bubble no longer renders
  dark text inside it.
- An attached file now lines up with the message box instead of sticking out to
  its left.

## 1.0.34 — 2026-08-23

Bundled runtime: Agentlas OS v1.2.16 (6d0d7e7eafaa96ebbed92e1a2223b01f13eed245).
Source readiness does not prove a public installer or update feed; the
Releases page stays the authority.

- Cloud agent publishing: a publish that is still live is no longer reported as
  a failed receipt ("uploaded but failed"), and files the server withholds from
  a package are now named in the result instead of vanishing silently. These
  landed just after the 1.0.33 build was cut, so 1.0.34 carries them.
- The app now tells the Agentlas server which version is running (version, OS,
  CPU architecture, release channel, and a per-install random id — nothing
  else), once after the window opens and then every six hours. This is what
  lets us say how many installs a broken release actually reached; during the
  1.0.31/1.0.32 incident the only evidence was GitHub download counters.

## 1.0.33 — 2026-08-23

Bundled runtime: Agentlas OS v1.2.16 (6d0d7e7eafaa96ebbed92e1a2223b01f13eed245).
Source readiness does not prove a public installer or update feed; the
Releases page stays the authority.

- Fixes the 1.0.32 launch crash ("Cannot find module ../../plugins/agentlas-browser/plugin.json").
  The signed macOS package was built from a config that had not picked up the
  built-in plugin manifests, so the app threw in the main process before any
  window opened. The package now carries them again, and the build refuses to
  produce an installer whose app.asar is missing anything the app requires at
  launch — checked on the packaged .app itself, not only on the config.

## 1.0.32 — 2026-08-23

Bundled runtime: Agentlas OS v1.2.16 (6d0d7e7eafaa96ebbed92e1a2223b01f13eed245).
Source readiness does not prove a public installer or update feed; the
Releases page stays the authority.

- Public Hub agents can finally join your One Team. Call-only listings — the
  ones whose creators keep their instructions private — now take a seat in the
  organisation like anyone else, and every run they participate in is executed
  through the Hub borrow path, never as an empty local prompt. That covers the
  taskforce room, the team preflight (which now offers the external workforce
  door for them), and their own 1:1 chat.
- The marketplace manifest omitting the callable flag no longer blocks the
  seat: the install flow re-checks the search listing before concluding a
  package is broken.

## 1.0.31 — 2026-08-23

Bundled runtime: Agentlas OS v1.2.16 (6d0d7e7eafaa96ebbed92e1a2223b01f13eed245).
Source readiness does not prove a public installer or update feed; the
Releases page stays the authority.

- One Team is a conversation now, all the way through. One coordinates the
  taskforce room as its standing CEO, teammates speak as themselves, and a
  plan or PRD arrives as a rendered document instead of a chat bubble.
  Replies fold behind an SNS-style "+N replies" pill, the speaker's character
  sits above what it said, and characters are drawn large enough to recognise.
- Browser work is itself the output. The built-in Browser opens inside the
  Work outputs rail when the team actually navigates, keeps its tab even as
  new artifacts stream in, and comes back — same page, same address — when
  the room is reopened. The automatic presentation no longer loses to the
  activity feed; the full PRD-to-build Luna journey passes with the imagegen
  consent asked separately, and the recording comes from that run.
- Documents, code, media and maps render natively in One: office files, an
  in-app code viewer, live video and audio, and a map layer, with a file
  watcher keeping live previews honest about what is on disk.

## 1.0.30 — 2026-08-21

Bundled runtime: Agentlas OS v1.2.16 (6d0d7e7eafaa96ebbed92e1a2223b01f13eed245).
Source readiness does not prove a public installer or update feed; the
Releases page stays the authority.

- A resident CLI now shows up on screen as it actually is. A session that stays
  alive after a turn ends was invisible: you could not tell what was still
  running, and a process that had closed looked the same as one that never
  started. Residency now reports running, idle and closed for real held
  sessions only — a row with activity but no process is not drawn, because
  drawing a process that does not exist is the failure this is meant to end.
  The network panel and the cockpit read that through the run ledger and say
  "CLI process closed" in as many words, and a closed node keeps its panel open
  rather than disappearing: that it closed is precisely the thing worth seeing.
- The Workforce protocol pin moved to 2026-08-21.1 so the newly released engine
  is a match rather than a contract-drift warning on every staffing call.
- An automation built by describing it could not have its name or schedule
  changed. Its target is the built-in orchestrator, which the agent picker
  hides as a system agent, so the automation's own editor found no valid target,
  disabled Save, and left "run this every ten minutes" unreachable unless the
  person reassigned the automation to a different agent. Hiding is a rule about
  what you may newly pick; showing back what is already chosen does not conflict
  with it — a stored value is only a person's choice if the person can see it.

## 1.0.29 — 2026-08-21

Bundled runtime: Agentlas OS v1.2.12 (2b075361f07f25577994f0ce87f46f33ac41ec64).
Source readiness does not prove a public installer or update feed; the
Releases page stays the authority.

- An automation built by describing it could never have its name or schedule
  changed. Its target is the built-in orchestrator, which the picker hides as a
  system agent — so opening that automation's own editor showed no valid target,
  disabled Save, and left "run this every ten minutes" unreachable unless the
  person switched the automation to a different agent. The editor now always
  offers back the target the automation already uses; fresh choices stay filtered.
- Only a boundary can stop a run now. A verification that backs its judgment with
  an independent observation — "does the file it says it moved exist on disk" —
  still fails the run when the world disagrees. A verification that only weighs a
  value's quality does not: it does not know the goal, and it was stopping runs
  that had done exactly what the person asked. Its finding is recorded and handed
  to the completion judgment, which is the one place that holds the approved goal.
  When the record cannot settle whether the goal was met, the run asks a person
  instead of guessing in either direction.
- A correct automation could be recorded as failed. The completion judgment saw
  only the last node's output — in a graph that ends in verifications, the single
  word "pass" — so a run that filed three attachments and a run that had nothing
  to do looked identical, and the quiet one was rejected for "no evidence the
  task was completed". It is now given the host's record of what each step
  produced. That alone was not enough: told the details, it rejected a run for
  setting an unreadable invoice aside — which is exactly what the person's saved
  goal asked for. The judgment had never been told the goal. It is now, and it
  accepts both the working run and the quiet one.
- An automation could file every attachment correctly and still be recorded as
  complete while nothing had moved. The model prefixed one sentence to the JSON
  it was asked for, the next step could not parse it, swallowed the failure and
  produced an empty list — and "every file it says it moved really exists" is
  vacuously true of nothing. Whether a value is read by a machine is now decided
  in one place, and both the author (which values get a format contract) and the
  run (which values get their JSON recovered from surrounding prose) ask it.
  Values only people read are left as prose.
- A verification could be placed before the step that produces the evidence it
  was told to judge on. The run filed everything correctly and then stopped at
  five of eight steps because the evidence did not exist yet — and the order is
  chosen by the compiler, so there was nothing the user could fix. A check is
  now placed after both the step it judges and the step that makes its evidence.
- Edges leaving a fork were not drawn. A graph whose chain was complete appeared
  on the canvas as two disconnected clusters, because a branch node offers only
  a true and a false handle and an edge with neither pointed at a handle that
  does not exist. Both the authoring side and the canvas now name the side.
- An empty result is no longer failed on sight. Work that ran and found nothing
  to do — a quiet day, everything already processed, a condition not met — passes
  when the step says why it is empty; an unexplained empty result still fails.

## 1.0.28 — 2026-08-20

Bundled runtime: Agentlas OS v1.2.12 (2b075361f07f25577994f0ce87f46f33ac41ec64).
Source readiness does not prove a public installer or update feed; the
Releases page stays the authority.

- A freshly installed CLI could never obtain the graph engine: the download
  function existed but nothing called it, so every automation failed with
  "vendored Desktop Core is unavailable". The run command now fetches on a
  cache miss, and a gate pins that the run path can reach the fetch.
- The keychain host looked for keytar only beside itself. The downloaded engine
  omits it on purpose, so the lookup threw and killed the node. The host now
  supplies the path, and not finding it is reported as unavailable.
- A threshold watcher no longer fails on quiet days. Saved graphs are checked
  for a verification that demands content on a value a branch tests for
  emptiness; the recovery panel moves it inside the branch instead of deleting
  it. A step wired back to itself is dropped; a loop with no branch to leave it
  is explained before the run rather than at it.

- Onboarding no longer ends by closing. The last step now leads into setup —
  browser credentials, then plugins — and Skip leads there too. The key moved to
  v3 so existing users see it once after updating, and an interrupted setup
  resumes where it stopped instead of replaying the tour.
- Adding an MCP or plugin opens a dialog in place instead of navigating to the
  marketplace. Search, filters, multi-select, one card per tool; Settings and
  onboarding share it. Plugins are gone from the marketplace listing entirely,
  not just its tab.
- Cards say what a pick will ask for before it is picked: ready to use,
  sign-in required, already signed in, or API key needed (which can be added
  later). The hub already published this; the desktop had been discarding it.
- Remote MCP servers can authenticate with OAuth. Discovery, dynamic client
  registration, PKCE with the resource parameter, loopback callback and refresh.
  The consent window opens in the Agentlas browser profile, so a service you are
  already signed in to asks for consent rather than a password. Tokens are keyed
  per server instead of sharing one global vault entry.
- The approval sheet always offers Approve, Always approve and Reject. A
  high-risk request with an ambiguous verdict used to hide every approving
  option, leaving only reject, ask and remind — no way to approve the thing you
  had just asked for.
- Always approve now covers every approval channel in that conversation. One
  task used to ask three separate times because the decision sheet, the browser
  action and the runtime tool call each kept their own permission. Payments and
  browser code execution still ask every time.

## 1.0.27 — 2026-08-19

Bundled runtime: Agentlas OS v1.2.12 (2b075361f07f25577994f0ce87f46f33ac41ec64).

- A step that declares it consumes a value now actually receives it. Code steps
  always did; agent and output steps only ever saw `{{name}}` substitution, so a
  step could declare an input and get nothing. Measured on a threshold watcher
  whose reporting step said "using only the numbers in the report you are given"
  and was handed none, while the step before it had computed every number
  correctly.
- A threshold watcher no longer fails on the days nothing crossed the threshold.
  The builder was putting a check that demanded content on the very value a
  branch tests for emptiness, so the automation failed on exactly the ordinary
  days. Blueprints carrying that shape are sent back with the specific move to
  make, and the rule stops firing once the check sits on the side that has a
  value — a first version rejected its own repair and the builder gave up after
  four tries, leaving no automation at all.
- "No runtime here can grade" is answered differently from "try again in a
  minute".

Source readiness does not prove a public installer or update feed; the
Releases page stays the authority.

## 1.0.26 — 2026-08-19

Bundled runtime: Agentlas OS v1.2.12 (2b075361f07f25577994f0ce87f46f33ac41ec64).

- Automations built from a plugin (`hep-graph`) could not finish at all: one
  keychain read froze the whole process. A macOS keychain item carries the ACL
  of the program that created it, so another executable triggers an
  authorization prompt — and on a host with no screen to show it, keytar never
  returns and takes the event loop with it. A `setTimeout` in the same process
  does not fire, so no in-process deadline can rescue it. Keychain calls now run
  in a child process with a hard deadline wherever the prompt cannot be
  answered; a read that times out reports "no value" and names the key instead
  of going quiet, and writes fail loudly rather than pretending to save.
- The judge never saw structured results. A step that returned JSON — the normal
  shape, since later steps read its fields — reached the checklist as the literal
  `[object Object]`, so correct output was graded as empty.
- A failing check no longer finishes as success. Its verdict used to be written
  to a variable while the run carried on, because every retry path depends on a
  loop the graph may not have. A failure now stops the node unless something will
  actually receive it.
- The terminal and the desktop share one database and disagreed on a runtime's
  name (`antigravity` vs `agy`), so a runtime the person had chosen was skipped as
  unavailable and a fallback ran in its place while the screen still showed the
  choice. Both directions now translate at the boundary.
- The daemon reports which database it opened, and the terminal refuses to hand
  it a graph meant for a different one.
- Korean schedules read the way people say them: 매일 오전 8시, 매주 월요일 오전 9시.

Source readiness does not prove a public installer or update feed; the
Releases page stays the authority.

## 1.0.25 — 2026-08-19

Bundled runtime: Agentlas OS v1.2.12 (2b075361f07f25577994f0ce87f46f33ac41ec64).

- One runtime capability descriptor with per-row evidence, probed against the
  installed CLIs, so a CLI upgrade alarms instead of silently drifting.
- Antigravity runs receive MCP servers (the "no MCP surface" claim was refuted
  by probe), and read-permission runs receive approved MCP tools too — browser
  and lookup tools work without write permission.
- Grok runs carry the system prompt as a real system role, keeping the prompt
  cache warm.
- Questions survive every surface: sheetless surfaces (telegram, mobile)
  flatten the ask fence to readable text instead of deleting it.
- Slash-command autocomplete now sees cursor commands and antigravity skills.

Source readiness does not prove a public installer or update feed; the
Releases page stays the authority.

## 1.0.24 — 2026-08-18

- Agent screen captures get a durable home at ~/.agentlas/captures: the
  control server persists every capture and returns the saved path, and the
  playwright and agentlas-browser MCPs write screenshots there instead of a
  temp dir that gets reaped.
- Chat display cleaners no longer rewrite markdown image sources, so
  captures render inline in Work and One instead of a silent blank.
- A markdown image whose file is missing shows an honest missing-image card
  instead of an empty box.
- This release binds Agentlas OS v1.2.11 at b1e98e8c01b1cd54cb84fd41e244b46f58ff6e6a
- Source readiness does not prove a published installer or update feed; the
  Releases page remains the authority for the downloadable installer.

## 1.0.23 — 2026-08-18

- Cloud publish excludes machine-local state, auto-trims the package to
  limits, and explains refusals without echoing raw bodies.
- Escalation decides staffing from what happened in the run, not from words
  in the request.
- Mobile bridge: publish to the Hub and price it from a phone.
- Per-work-order rent with project toggles and a hard gate, the day-lease
  dialog on two channels, agent picker search, a performance pass, and the
  revived bundle-contract gate.
- Project staging keeps agents under their own identity, and deletion
  reaches the pool.
- This release binds Agentlas OS v1.2.11 at b1e98e8c01b1cd54cb84fd41e244b46f58ff6e6a
- Source readiness does not prove a published installer or update feed; the
  Releases page remains the authority for the downloadable installer.

## 1.0.22 — 2026-08-17

- The prompt guard is sized against the runtimes instead of a guess. 120,000
  characters was an arbitrary number that happened to clear one day's bundle;
  merging the canonical command bodies took the margin to ~16k, at which point
  the ceiling had turned back into a ration on the contract itself. It is now
  400,000 (~100k tokens) against runtimes that carry 200k to 1M — a runaway
  guard, not a budget.
- Binds Agentlas OS v1.2.10, whose canonical command bodies carry every
  runtime's rules and no longer repeat them: for four of the twelve commands the
  Claude copy had been the thin one, and the shorter copies held contract rules
  it never had.
- This release binds Agentlas OS v1.2.10 at e378c0addf67527b4ad3934dd3229b224dbc146e
- Source readiness does not prove a published installer or update feed; the
  Releases page remains the authority for the downloadable installer.

## 1.0.21 — 2026-08-17

- Build finishes. Seven defects sat in series between the interview and a
  registered package, and each one only became visible once the one before it
  was fixed: the contract scaffold was guarded by a condition that could never
  be true, so a build that answered every interview question left an empty
  folder; the interview receipt could not see the answer the host was carrying
  that turn; a zero-file result was reported as "package integrity verification
  did not pass. Generated files were preserved", which is a false sentence when
  nothing was written; and the canonical command substituted the current turn's
  text for `$ARGUMENTS`, so a repair round put its own forty-line blocker list
  into the system prompt and a long enough round crossed the character budget
  and ended the build outright.
- A build that stops with blockers now gets the list. Both endings — the model
  that prints its completion line and the model that simply stops — feed the
  same loop, and each round names one file to fix, starting with the cards the
  contract derives everything else from.
- The builder prompt carries `.agentlas/mode-map.json` and the mode/overlay
  contracts it names, with `$ENGINE` pinned to the copy the prompt quotes.
- Bundled Python ships its own `jsonschema` and no longer reads the user's
  site-packages. Schema validation was not passing; it was never running.
- This release binds Agentlas OS v1.2.9 at 2d86363202cf5725c4eb5764dcb25865dbc9fdb1
- Source readiness does not prove a published installer or update feed; the
  Releases page remains the authority for the downloadable installer.

## 1.0.20 — 2026-08-16

- One steering can be taken back: every queued "다음 지시" has an × (Main removes
  it from the queue), Stop clears the strip together with Main's queue, and an
  instruction typed while the run is still preparing is queued instead of lost.
- Markdown answers keep their shape: `---` draws a rule, one level of nested
  lists renders, ordered lists honour their start number, and the identity-badge
  cleaner no longer collapses whitespace across the whole answer (which dedented
  nested lists).
- A run stopped mid-marker no longer leaves "<<agentl" at the end of the answer
  (Desktop and Mobile share the fixture).
- Agent architecture migration layer: registered agents are swept once on the
  first boot after this update (schema 95 → 96, `agent_architecture_migrations`
  ledger); a live copy with 170 agents took a few seconds with 0 failures.
- Loadout editor edits the agent's files where they are described; roster names
  come first and engine text assets are editable; experience chips promote
  themselves; the host records the turn when the model stays silent.
- This release binds Agentlas OS v1.2.7 at 1246167e1533e62b22231781332656ec9b35af2e
  (unchanged from 1.0.18).
- Source readiness does not prove a published installer or update feed; the
  Releases page remains the authority for the downloadable installer.

## 1.0.19 — 2026-08-16

- 기억 sheet lists what One actually remembers (same rows as the memory map,
  with search and "잊기"); empty proposal/saved lists are hidden.
- One's bottom sheets follow the app's neutral surface language; the intro
  presents One as a personal agent that knows you and commands many agents;
  Korean titles wrap at word boundaries.
- This release binds Agentlas OS v1.2.7 at 1246167e1533e62b22231781332656ec9b35af2e
  (unchanged from 1.0.18).
- Source readiness does not prove a published installer or update feed; the
  Releases page remains the authority for the downloadable installer.

## 1.0.18 — 2026-08-16

- One's output rail is resizable (drag its left edge, 300–720px, persisted).
- A failed turn shows the runtime's own reason under "· 실패" (Codex usage limit
  text instead of a bare "exit 1").
- Markdown never draws an empty fenced code block, whatever emptied it.
- Answers no longer show an empty code box. A model that wraps a control block in
  a fence left the fence behind when the block was stripped, so the reply ended
  with a dark box labelled JSON and one blank line. Reported by a user, fixed on
  main after 1.0.17 was already built — which is why this release exists.
- Ordinary Korean writing is no longer discarded as prompt injection. The curator
  decided injection from a list of seven Korean sentence endings, so instructions
  written the way instructions are written were rejected: dosage and care steps
  ("하루 3회 식후에 복용하세요", "개봉 후에는 냉장 보관하세요") and app steps
  ("설치 후 앱을 다시 시작해줘"), while other endings passed. The split was which
  ending was on the list, not what the sentence meant. The explicit English
  override phrasing still rejects, and the real boundary stays at the PreToolUse
  broker.
- Binds Agentlas OS v1.2.7 at
  1246167e1533e62b22231781332656ec9b35af2e.
- Source readiness does not prove a published installer or update feed; the
  Releases page remains the authority for the downloadable installer.

## 1.0.17 — 2026-08-16

- This is the first published build after 1.0.15: the 1.0.16 section below
  existed in source only and was never published, so everything listed there
  ships in this release too.
- This release binds Agentlas OS v1.2.6 at 80e62ef7e23f4ea577b54c53e91723edd903ef23
  (project map reaches the agent and grows from work; runtime registry, ACP
  client, `agentlas-one uninstall`, drift status). Behaviour change from the
  engine: project bootstrap defaults on (opt out `AGENTLAS_PROJECT_BOOTSTRAP_AUTO=0`).
- **One reads like Codex.** Every turn keeps its own work block: while the model
  works, the line above the answer is the model's latest reasoning headline (its
  own words, streamed as a typed reasoning row from Codex summaries, Claude
  thinking, ACP thoughts, local `reasoning_content`) with a left→right light
  sweep; when it settles it collapses to "27s 동안 작업 ›" and opens onto what
  actually happened in Codex vocabulary — 탐색함 (Read/List/Search lines, shell
  parsed like Codex), 실행함 `cmd`, 편집함 file (+n −m), 생각함 with the
  model's summary, 호출함. Past turns are rebuilt from the run ledger (tool
  args, result previews, reasoning summaries, working folder are now kept), so
  reopening a thread shows the same rows and paths are relative to the run.
- The answer is always the answer: the model's Markdown message is never hidden
  behind a result card (the card carries files, sources and actions only), and
  Main persists the model's text instead of a "your result is ready" line.
- Fixed while measuring against Codex/Paseo/Antigravity: a queued next
  instruction shown twice (once as a bubble, once in the queue), the previous
  answer vanishing while a queued instruction ran, a stop the person asked for
  reported as "failed", the red system banner, the "여기서 멈췄어요" card, a
  directory listing turned into a "선택·제품·핵심 내용" comparison table by a
  bullet-shape guess, tool completions wiping the live command, absolute paths.
- Codex runs now request `model_reasoning_summary=auto`; Antigravity tool rows
  carry their parameters and output.
- Markdown answers keep single line breaks; diagrams (mermaid) and math render.
- One no longer draws an empty code block under an answer: the fence lines a
  model wraps around a control block are removed with the block.
- Source readiness does not prove a published installer or update feed; the
  Releases page remains the authority for the downloadable installer.
- New engine kind "acp" — the open seat (Phase B-1). Any agent that speaks the
  Agent Client Protocol shows up in the engine picker without a release:
  built-in specs (OpenCode, Goose, GitHub Copilot CLI) when installed, and any
  Terminal profile saved in the new ACP mode (Settings → Terminal profiles →
  command + args, seven presets). Models come from the agent's ACP session/new.
- Model discovery has a contract: every runtime probe returns `ok /
  unsupported / failed` (`RuntimeStatus.modelDiscovery`). Non-empty CLI output
  that parses to zero models is a loud `failed` (yield regression), never an
  empty menu; the last good list is kept on disk and shown as stale.
- 4-tier model catalog (bundled models.dev snapshot → 24h remote refresh →
  runtime probes → `~/.agentlas/model-overrides.json`). Context windows come
  from the catalog instead of a 128k constant; `gemini-3.7-flash-high` resolves
  to its base model plus effort.
- Cursor, Grok, and Kimi run through one generic ACP runner (dependency-free
  JSON-RPC over stdio): tool calls arrive in the protocol's fixed vocabulary,
  refusals are markers, auth methods are a menu. `AGENTLAS_DISABLE_ACP=1`
  restores the legacy drivers. Kimi's model list now comes from ACP
  `session/new`.


## 1.0.16 — 2026-08-15 (source only — never published; shipped in 1.0.17)

- Stops the final display layer from deleting shell code blocks. A command the
  user was told to run no longer disappears from Work while the same text sits
  intact in the database.
- Stops replacing localhost preview URLs with the words "local preview"; the
  address is what the user needs in order to open the result.
- Removes the guard that dropped everything before a completion sentence based
  on a list of common words. Prose and progress logs cannot be told apart by
  vocabulary, so that guard eventually ate real answers.
- Lets the user answer a runtime's permission request. Every runtime asked
  differently and none of it reached the screen: a headless run has no approver,
  so the CLI denied the call itself and recorded it as a user rejection for a
  choice nobody made. Approval is now one contract with two shapes — a live
  request that waits for the answer, and a notice for a call that was already
  denied and can only widen the next run — drawn as a bottom sheet that renders
  each case differently.
- ACP runs now ask before acting instead of being answered on the user's behalf.
- Antigravity denials are detected structurally rather than by wording, and an
  empty answer with denied tool calls is carried as a failure instead of passing
  as success — that combination is what made a run look like it had stopped.
- Claude Code denials name the blocked command.
- Kimi states that its read-only boundary is not enforceable, because the
  permission chip is never passed to that CLI at all.
- Settles runs for every CLI runner, not just three. Cursor, Grok and Kimi still
  ended only on `close`, so a CLI that exited while a grandchild held its output
  left the run pending — the same defect already fixed elsewhere. The contract
  test now selects runners by whether they spawn a CLI instead of listing them by
  name, which is why the gap survived a gate.
- Grok now reports approval-blocked tool calls like its siblings.
- Replaces literal NUL separators in five source files with the escaped form.
  They made file(1) classify those files as binary, so every grep-based check
  skipped them silently — including the file holding the reported defect.
- Account-revealing absolute paths and already corrupted bytes are still hidden.
- Stops One conversations from bleeding into each other. Leaving a running
  conversation and coming back showed both threads merged under the newer
  title, because the thread loader skipped its history fetch whenever the chat
  had a live run attached — a fact about the run, not about what was on screen.
  It now skips only when the screen is already showing that conversation.
- Pictures pasted into One stay. They arrived twice (the clipboard exposes the
  same file two ways and each read mints a new object, so deduping by identity
  never matched), never appeared in the thread once sent (One's message model
  had no place for an attachment, and a picture-only turn was dropped
  entirely), and were never stored — the only caller passing images to the
  database was the mobile bridge.
- Antigravity writes into the folder you are working in. The spawn directory
  and the registered workspace were computed separately with different
  fallbacks, so a run started without a project passed no workspace at all and
  the agent fell back to its own scratch directory while reporting success.
- Read-only means read-only for Claude Code. Asked to create a file on a read
  run it simply created it, while Codex, Antigravity and Grok all refused; read
  passed no arguments at all on the assumption that a headless session
  auto-denies. It now removes the tools that can change things, and says so in
  the session instead of letting the model spend minutes looking for a way
  around a limit nobody explained.
- A spent quota is no longer reported as an authentication problem, and an ACP
  agent's real reason survives: agents put it in the error's `data` while
  `message` holds the generic JSON-RPC wording, so a missing provider read as
  "Internal error" and nothing else.
- The blocked-tool card names the command, appears once, and its "allow next
  time" actually stores the grant.
- Antigravity reports its tool calls. The stream carries them and the runner
  read them and threw them away, so those runs showed one "Working" line for
  minutes with an empty output panel. Tool sections are now sorted by what a
  tool did rather than by words in its name, which is why they were empty for
  every runtime except Claude Code.
- Answers can contain diagrams and math. ```mermaid blocks render as pictures
  and `$…$` / `$$…$$` as equations, both loaded only when they appear. A
  diagram that fails to draw falls back to its source, and prices like "$100"
  are not mistaken for math.
- Binds Agentlas OS v1.2.5 at
  54ec54ef8b08810668c11f506bd22015a3e71294.
- Source readiness does not prove a published installer or update feed; the
  Releases page remains the authority for the downloadable installer.


Known gaps carried past this release:

- Approval is answerable for ACP, which is the one runtime that asks before
  acting. The CLI runtimes deny before anyone can be asked, so their sheet can
  only widen the next run; replaying the blocked call itself is not implemented.
- The terminal engine still settles CLI runs on `close` alone. The desktop
  runners were fixed and are enforced by a contract test; the terminal spawn
  sites were surveyed but not changed.
- The embedded engine carries ten pre-existing test failures on its own main
  (template allow-read drift, workforce schema and golden vectors). They were
  verified as pre-existing against the previously published tag, not introduced
  here, and the v1.2.5 tag was pushed with that suite skipped once.

## 1.0.15 — 2026-08-15

- Gives Antigravity runs the permission flags every other runner already
  received, so a write run can actually use its tools instead of printing
  code it never wrote.
- Registers the working folder as an Antigravity workspace; without it a write
  was discarded silently while the model still reported success.
- Tells the runtime never to foreground a long-lived command; a dev server
  started in the foreground used to hold the run open until timeout even
  though the result was already serving.
- Labels an interrupted answer as interrupted when it is persisted, so a
  partial stream is no longer read as a finished result.
- Settles Tasks left running by a restart at boot instead of showing them as
  in progress forever.
- Seeds the project map on first contact, including read-only runs, without
  granting the project-memory activation that stays gated on write.
- Binds Agentlas OS v1.2.5 at
  54ec54ef8b08810668c11f506bd22015a3e71294.
- Source readiness does not prove a published installer or update feed; the
  Releases page remains the authority for the downloadable installer.

## 1.0.14 — 2026-08-15

- Hides the host-only `<<agentlas-goal-complete: ...>>` marker from Work chat,
  including persisted final messages and streaming tails.
- Sanitizes malformed UTF-8 replacement characters at the final display
  boundary so broken bytes cannot surface as `???`/replacement glyphs.
- Keeps valid surface manifests structured while removing their protocol
  envelope from the user-facing answer.
- Binds Agentlas OS v1.2.4 at
  d2dbd5a9697fd94dd69457f009bea1f66d6e6084.
- Source readiness does not prove a published installer or update feed; the
  Releases page remains the authority for the downloadable installer.

## 1.0.13 — 2026-08-15

- Prevents a Work run from remaining stuck after a CLI process exits while a
  child process still holds stdout or stderr open; the run now settles after a
  bounded close grace period.
- Flushes Antigravity's final UTF-8 decoder bytes and trailing JSON line, and
  refuses to persist a response when every available candidate is malformed.
- Removes Agentlas control blocks, surface JSON, identity badges and replacement
  characters from Work chat display, including older persisted messages.
- Labels recoverable partial answers as interrupted and avoids saving empty
  assistant bubbles when an invocation produces no user-facing text.
- Source readiness does not prove a published installer or update feed; the
  signed release and Releases page remain the authority for the downloadable
  installer.

## 1.0.12 — 2026-08-15

- Unifies Agent Toolbox teams under one detail surface with Description and
  Metadata tabs; every available team keeps its CEO → HQ → specialist graph.
- Adds source-labelled X deletion for local, Agent Cloud, and Hub assets,
  including project detachment and shared-member-safe cleanup.
- Prevents copied/re-imported local packages from creating duplicate identities
  and makes the composer’s + → @ team selection path functional.
- Binds Agentlas OS v1.2.4 at
  d2dbd5a9697fd94dd69457f009bea1f66d6e6084.
- Source readiness does not prove a published installer or update feed; the
  Releases page remains the authority for the downloadable installer.

## 1.0.11 — 2026-08-14

- Retries the source-owned Antigravity updater after a short transient failure
  instead of keeping `agy` stale for the generic six-hour CLI cooldown.
- Adds a migration regression proving that the retired Gemini `0.51.0 → 0.55.1`
  failure record is removed, `agy update` is invoked automatically, and only
  the verified Antigravity result is persisted.
- Binds Agentlas OS v1.2.4 at
  d2dbd5a9697fd94dd69457f009bea1f66d6e6084.
- Source readiness does not prove a published installer or update feed; the
  Releases page remains the authority for the downloadable installer.

## 1.0.10 — 2026-08-14

- Moves CLI auto-update ownership into the Desktop main process so Antigravity
  is checked even when the Dashboard usage card is not open.
- Invalidates the pre-migration Gemini/Antigravity update journal and verifies
  the installed `agy` version after its source-owned update command completes.
- Adds a regression fixture for a real update result without touching the host
  Antigravity installation.
- Binds Agentlas OS v1.2.4 at
  d2dbd5a9697fd94dd69457f009bea1f66d6e6084.
- Source readiness does not prove a published installer or update feed; the
  Releases page remains the authority for the downloadable installer.

## 1.0.9 — 2026-08-14

- Unifies Agent Toolbox team details under one Description/Metadata surface.
- Renders every stored CEO-to-specialist org-chart node instead of dropping
  nested members behind a stale resolver projection.
- Makes X removal source-aware: local sources move to Trash, Agent Cloud owned
  packages are deleted, Hub entries lose their bookmark, and member installs
  are cleaned without deleting shared agents or conversations.
- Prevents duplicate local UUIDs on copied/re-imported packages and repairs
  legacy duplicate agents, firms, references, and routes idempotently at boot.
- Binds Agentlas OS v1.2.4 at
  d2dbd5a9697fd94dd69457f009bea1f66d6e6084.
- Source readiness does not prove a published installer or update feed; the
  Releases page remains the authority for the downloadable installer.

## 1.0.8 — 2026-08-14

- Keeps One's live Activity attached after renderer reload or run attachment,
  including the worker and role context for tool rows.
- Keeps the One conversation column usable on narrow task-active windows
  instead of collapsing to a zero-width grid track.
- Deduplicates worker/tool entries in the artifact rail so the visible
  sub-agent list reflects the actual run participants.
- Continues to bind Agentlas OS v1.2.4 at
  d2dbd5a9697fd94dd69457f009bea1f66d6e6084.
- Source readiness does not prove a published installer or update feed; the
  Releases page remains the authority for the downloadable installer.

## 1.0.7 — 2026-08-14

- Mirrors Desktop runtime model pins and orchestrator/worker role pools through
  the Mobile Bridge, including Antigravity as a selectable runtime.
- Adds chat-scoped runtime pins so One and Work send the selected provider,
  model, effort and context mode to the actual Desktop invocation.
- Exposes the same role defaults in Mobile Settings and adds a One composer
  model control instead of leaving model selection as decoration.
- Binds Agentlas OS v1.2.2 at
  0ef47d1bec6ad0cb2fed1024661753c1a83377ee.
- Source readiness does not prove a published installer or update feed; the
  Releases page remains the authority for the downloadable installer.

## 1.0.6 — 2026-08-14

- Fixes Gemini/Antigravity model discovery when agy emits tab-separated model
  identifiers and human-readable labels.
- Binds Agentlas OS v1.2.2 at
  0ef47d1bec6ad0cb2fed1024661753c1a83377ee.
- Source readiness does not prove a published installer or update feed; the
  Releases page remains the authority for the downloadable installer.

## 1.0.5 — 2026-08-14

- Binds Agentlas OS v1.2.1 at
  bdcc80db5b78b93ae355a5e6ba179bfa28f00123.
- Carries the fail-closed Python runtime resolver, graph skill mirrors, and
  default-session capability descriptor fix into the signed Desktop bundle.
- Source readiness does not prove a published installer or update feed; the
  Releases page remains the authority for the downloadable installer.

## 1.0.4 — 2026-08-13

- Keeps the memory map as One's first surface even when the Main memory-map
  projection is temporarily unavailable. The renderer now falls back to an
  empty map canvas instead of restoring the retired logo/hero screen.
- Adds the fallback to the One visual contract so a future API, loading, or
  empty-graph regression cannot silently bring the old first screen back.
- Binds Agentlas OS v1.2.0 at
  8b3f8bcffdfc57bf4991ed6e43d153d9230ea186.
- Source readiness does not prove a published installer or update feed; the
  signed release must still pass the public release and update-channel gates.

## 1.0.3 — 2026-08-13

- Restores the memory map as One's stable first surface and removes the
  redundant opening logo/hero treatment.
- Wires Read only, Accept file edits and Full access through the actual Codex
  and Claude runtime boundaries, with the effective mode visible in Activity.
- Unifies One decision, memory, profile, automation, browser approval, API-key
  and project/session overlays under one bottom-sheet token contract.
- Adds Codex-style project/session continuation and a live plugin/MCP list to
  the One composer without routing the user through Work.
- Rebuilds One Activity from typed runtime evidence, including cancellation,
  steering, tools, decisions and terminal state, while filtering host-only
  diagnostics.
- Caps T-rex presentation generation at ten slides for a single reviewable
  output.
- Binds Agentlas OS v1.2.0 at
  8b3f8bcffdfc57bf4991ed6e43d153d9230ea186.
- Source readiness does not prove an installed update; the signed candidate
  must still pass notarization, Gatekeeper and transactional-install checks.

## 1.0.2 — 2026-08-13

- One's model picker now lists every locally connected runtime, not only the
  runtime that happened to be active when the conversation opened. Selecting a
  model persists that exact provider/model pair on the conversation.
- Adds the Claude Code `fable` alias, verified by a real local Claude Code
  invocation, instead of hiding it behind an incomplete model discovery list.
- A running Work or One chat now sends the next instruction from the same round
  composer control immediately, queues it without cancelling the active model,
  and preserves the eventual final answer across reconciliation.
- Binds Agentlas OS v1.2.0 at 8b3f8bcffdfc57bf4991ed6e43d153d9230ea186. Source readiness does not prove a published installer or update feed.

## 1.0.1 — 2026-08-12

- Fixes the release compatibility contract to match the persisted database migration target.
- Binds Agentlas OS v1.2.0 at 8b3f8bcffdfc57bf4991ed6e43d153d9230ea186. Source readiness does not prove a published installer or update feed.

## 1.0.0 — 2026-08-12

Binds Agentlas OS v1.2.0 at
8b3f8bcffdfc57bf4991ed6e43d153d9230ea186.

- Keeps the active model turn visible while a follow-up direction is accepted,
  then attaches the replacement run without navigation or a transcript reset.
- Persists intermediate activity as concise feedback rows and prevents stale
  hydration or post-final reconciliation from removing a completed response.
- Adds the One composer/runtime feedback surfaces and automation attention
  projection while retaining the existing project and memory boundaries.

## 0.9.88 — 2026-08-12

Binds the same Agentlas OS v1.1.111 at
ee1f23911f378b6d521e64d89713c4ef15eb38e9.

- Curator reads four judgments from the shared ruleset instead of hardcoding
  them: `projectSpecificsGuard.noWorkspaceFallback`, `narrowAgentRepoTo`,
  `teamLayerByKind.domainIsDefault`, and the dreaming idle/cooldown timings.
- Fixes a declaration/behaviour disagreement: a project-scoped learning with no
  bound folder fell back to `team_memory` while the ruleset declared `session`,
  promoting one person's project fragment into shared team memory.
- `npm run test:one` now runs the curator fixture conformance gate first, so the
  Desktop and OS executors are checked against the same cases on every run.
- These source gates do not themselves publish a release; the Releases page
  stays the authority for what is actually downloadable.

## 0.9.87 — 2026-08-12

Binds the same Agentlas OS v1.1.109 at
610d2ce2dff4d5e15b8adba05b5115c992cbb376.

- A recoverable Codex diagnostic is no longer promoted into a failed turn after
  the model has produced an answer and the protocol has completed. In the live
  reproduction, the same SessionEnd hook-timeout warning that erased the prior
  reply now finishes with a durable assistant row and a completed receipt.
- If any runtime genuinely fails after streaming useful text, Desktop persists
  that visible partial answer before settling the failure. Returning from
  Dashboard or reloading the task therefore cannot leave only the user's input.
- These source gates do not themselves publish a release; the Releases page
  stays the authority for what is actually downloadable.

## 0.9.86 — 2026-08-12

Binds the same Agentlas OS v1.1.109 at
610d2ce2dff4d5e15b8adba05b5115c992cbb376.

- Work now uses the measured Codex Desktop proportions and feedback rhythm: a
  compact project header, a centered transcript, an attached running-goal row,
  quiet inline progress, and a 392-pixel inspector at the reference viewport.
- Sending another direction keeps the current model turn alive, paints the new
  instruction immediately, and follows the next attached run without a page
  transition. Explicit Stop remains the only action that cancels the run.
- A second transcript race is closed. When run settlement triggers a history
  read before the just-finished row is observable, that older snapshot can no
  longer erase the answer already on screen; matching is anchored to shared
  durable rows so repeated answers are not mistaken for an old one.
- Agent, File, Preview, and Memory stay available in the inspector. Generated
  files open in place, can be opened externally or revealed in Finder, dense
  output lists scroll, and narrow windows use an overlay instead of crushing
  the conversation.
- Memory curation keeps the evidence-shape and capability-widening gates wired
  through the shared ruleset, and the stable macOS installer can safely clean a
  prior read-only staging tree without touching user data.
- These source gates do not themselves publish a release; the Releases page
  stays the authority for what is actually downloadable.

## 0.9.85 — 2026-08-11

Binds the same Agentlas OS v1.1.109 at
610d2ce2dff4d5e15b8adba05b5115c992cbb376.

- Work transcript hydration is now monotonic. A history read that began before
  a live stream update can no longer resolve later and replace the screen with
  its older snapshot, so a final answer that has appeared stays visible.
- The deterministic chat gate holds an empty initial history snapshot until
  after a live final renders and verifies that the stale result cannot erase
  it. The same run types 371 Korean characters while 80 progress events arrive
  and observes no browser long task.
- These source gates do not themselves publish a release; the Releases page
  stays the authority for what is actually downloadable.

## 0.9.84 — 2026-08-11

Binds the same Agentlas OS v1.1.109 at
610d2ce2dff4d5e15b8adba05b5115c992cbb376.

- Dashboard project, task, team, confirmation, active-run, and readiness views
  keep bounded renderer snapshots across navigation. Store-change receipts
  invalidate only affected data, so returning to Dashboard paints immediately
  without leaving changed records stale.
- Work shows live partial output and the concrete file or command target while
  a model is operating. Sending another instruction keeps the active model turn
  alive, displays the instruction immediately, and starts it after settlement.
- One's quiet home is now a flat white durable-memory topology. It groups the
  real renderer-safe memory projection, scales continuously as memories grow,
  and exposes bounded metadata on hover without displaying memory content.
- Mobile Bridge now mirrors the project chat roster, exact owned Cloud-agent
  availability, automation topology, One memory-map metadata, and verified
  image previews through the same authenticated Desktop authority. Mobile does
  not receive local file paths or infer a team, release, or memory payload.
- These source gates do not themselves publish a release; the Releases page
  stays the authority for what is actually downloadable.

## 0.9.83 — 2026-08-11

Binds the same Agentlas OS v1.1.109 at
610d2ce2dff4d5e15b8adba05b5115c992cbb376.

- Memory curation reads the shared curator ruleset (curator-ruleset.json via
  curator-rules.ts) instead of hardcoded judgment, matching the OS executor;
  a fixture conformance gate checks both surfaces against the same cases.
- One import recognizes Korean and English evidence alike (isolated measure:
  168 imported where 33 had been) and a five-minute scheduler keeps the
  drawer caught up after boot.
- Dreaming dedup defaults on at boot unless a person explicitly chose
  otherwise; dedup records superseded_at instead of deleting.
- These source gates do not themselves publish a release; the Releases page
  stays the authority for what is actually downloadable.

## 0.9.82 — 2026-08-11

Binds the same Agentlas OS v1.1.108 at
088d7311261b803efa4bdb9b1a7397f4b5f20b9a.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- A test run no longer opens your real database. The gates in scripts/ opened
  the live store directly, and running them while the app was open corrupted
  the run-receipt table badly enough that the app stopped starting. Nothing was
  lost, but a script run now gets its own temporary store and says so.
- Codex rows show their effort again. Codex reports reasoning levels per model
  and they differ between models, but the picker only read the runtime-wide
  list, which Codex never sets — so the cell sat empty while six levels existed
  underneath. Each row now asks for its own model.
- The candidate badges no longer carry their meaning in color alone. Which row
  actually runs reads at a glance.

## 0.9.81 — 2026-08-11

Binds the same Agentlas OS v1.1.108 at
088d7311261b803efa4bdb9b1a7397f4b5f20b9a.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- A file the agent wrote counts as an artifact even when the answer never names
  it. The panel used to find files by scanning the answer's prose, so a reply
  that wrote a file and then discussed the result — without repeating the path —
  left the panel empty. Tool calls already carry the path, so it reads those
  too, through the same normalizer the tool rows use.
- An app the agent just started is something you can look at. A local address in
  the answer opens in the panel's browser viewer. Local addresses only:
  automatically opening any URL an answer contains would turn prompt injection
  into an outbound request from your machine.

## 0.9.80 — 2026-08-11

This release binds Agentlas OS v1.1.108 at
088d7311261b803efa4bdb9b1a7397f4b5f20b9a.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- Running an automation no longer stops to ask. A step that reaches outside
  used to wait for a person to click approve, which meant automations died
  quietly at the first outbound step — they run when nobody is watching, so
  that wait had no end. The defenses that do not need a person are unchanged:
  a simulation still never sends anything, a mutation without an idempotency
  key is still never retried, and an unverified side effect still stops the
  run.
- Files the agent produces now open by themselves in the right panel. Opening
  a file from the file list used to show its name and an empty body, because
  the list handed the viewer a placeholder that carried no content; it now
  reads the file. Only images opened automatically before, so documents,
  tables, and data files stayed invisible. PDFs render at all now — they were
  loaded over a scheme the window blocks.
- A goal survives the session that started it. Goal mode used to be a sentence
  added to one prompt; it now creates a durable goal with its own tasks, cycle
  accounting, and budget, and the loop continues from that state rather than
  from whether the model remembered to ask for another pass. A goal that
  stalls pauses and calls for help, and real progress lifts that pause — a
  goal meant to run for months would otherwise die the first quiet week.
- `hep-build` reports anonymous counters so build failures are visible to us
  without anyone filing a report. No paths, names, prompts, or error text ever
  leave the machine, and `AGENTLAS_TELEMETRY=0` or `DO_NOT_TRACK=1` stops it.

## 0.9.79 — 2026-08-10

This release binds Agentlas OS v1.1.107 at
1f590f74e28244ab1ed1996cc61c6d5b0f2b5553.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- Steering a running Work task now keeps the conversation visible while the
  current direction stops and the new instruction is queued. Returning from
  another screen is no longer required to repaint the answer.
- Long-running conversations avoid repeated full-history scans and preserve a
  lightweight view snapshot when leaving the task, reducing blank reloads and
  progressively slower streaming.
- The right rail now shows the project instruction and durable memory status
  beside the agents doing the work. Each attached agent row explains its
  purpose, while live activity takes precedence during execution.
- Renderer reads share bounded, invalidated IPC results. Store change events
  refresh the affected surface, and a replaced preload bridge cannot reuse a
  method bound to the previous bridge.
- Task and run-event hot paths avoid unchanged write transactions and table
  scans, including an indexed latest-run lookup and throttled reconciliation.
- The bundled Agentlas OS v1.1.107 adds working One checkpoints for OpenCode,
  OpenClaw, Goose, and Cursor and correctly wires checkpoints when One is
  switched on, independent of status-line ownership.

## 0.9.78 — 2026-08-10

This release binds Agentlas OS v1.1.106 at
20decf4d5e8f0164ce5ad3e7de5349638c417dd8.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- The Work right rail now names its primary surface Agents, not Tools or Team.
  A project still owns the work, while the people-like execution identities
  attached to it remain visible as agents.
- During a run, the agent responsible for the latest event and that event's
  actual activity appear first. Connected agents no longer crowd out live
  execution: three remain visible for recognition and the rest fold into one
  bounded disclosure.
- Project Memory now reads the existing project timeline contract instead of
  showing a static promise. It distinguishes saved PM Soul, sitemap, and code
  map state from missing, unreadable, or disconnected storage and shows recent
  durable work records with links back to their tasks.
- Project detail and task mentions use agent and agent-team terminology while
  preserving the project-first execution and memory ownership model.

## 0.9.77 — 2026-08-10

This release binds Agentlas OS v1.1.106 at
20decf4d5e8f0164ce5ad3e7de5349638c417dd8.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- Update recovery no longer mistakes a valid journal without an optional
  continuity backup for corruption. A temporary disk or SQLite backup failure
  therefore cannot silently pause automatic installs.
- A persisted recovery hold now keeps its original detection time across app
  restarts. Its six-hour safety window can expire for ordinary users instead
  of restarting forever each time the app opens.
- Packaged runtime dependencies are refreshed to remove the six high-severity
  audit findings present after v0.9.76, with no major dependency upgrade.
- The bundled Agentlas OS moves to v1.1.106, adding the persistent Agentlas One
  workspace and portable Claude Code and Codex host adapters to every Desktop
  installer built from this release.

## 0.9.76 — 2026-08-10

This release binds Agentlas OS v1.1.105 at
90e5cfa081637ec3ea5a701e67d29b100b88ea67.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- Work is project-owned from end to end. Project conversations use the Work
  orchestrator, while Agentlas One keeps its own identity, recovery flow, and
  runtime session instead of appearing inside a project task.
- New task now asks how to begin: start a new conversation or import a safe,
  project-matched Claude Code or Codex CLI transcript. Imported history stays
  attached to the selected project and leaves the original CLI session intact.
- Agent Toolbox now treats teams and individual agents as reusable project
  tools. It separates team identity from the controller agent, shows exact
  source and release binding, blocks ambiguous remote attachments, and keeps
  project memory separate from portable Experience Chips.
- Steering a running task now stops the current direction and resumes with the
  new instruction without requiring a trip to another screen. The composer and
  task controls have clearer active states and larger interaction targets.
- Project navigation no longer rescans up to 200 unrelated chats whenever a
  screen opens. Project detail uses the indexed project task ledger, and shared
  navigation reads already-materialized Tasks directly.
- Update cards show the target version, a bounded in-app changelog, a link to
  the full public release record, and one explicit update-and-restart action.
  The layout remains usable when the sidebar or window is narrow.
- Decision sheets now emphasize the concrete choice and consequence instead of
  a fixed metadata grid. Labels state whether a choice executes work, closes
  the sheet, or reminds you in 24 hours.

## 0.9.75 — 2026-08-10

This release binds Agentlas OS v1.1.105 at
90e5cfa081637ec3ea5a701e67d29b100b88ea67.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- Bundled Agentlas OS runtime moves v1.1.99 -> v1.1.104: upload no longer blocks
  on repairable structure/market gaps, five new host adapters, plugin-mirror sync.
- Team org chart: an imported team keeps its CEO -> division -> agent hierarchy
  instead of flattening every member under the CEO, and each level binds its real
  agent id so per-agent experience is reachable at every tier. Korean role and
  agent ids are preserved (they were being erased to empty keys).

## 0.9.74 — 2026-08-09

This release binds Agentlas OS v1.1.99 at
7524f206532c5c509be316d497781b240be3d487.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- Steps that fetch things can reach the internet again. Reading a page changes
  nothing, so such a step is written as a read step — and read steps had their
  network cut off, which killed most first steps outright. Writing files and
  reading secrets are still fenced off.
- An automation built from a description can now do what it described. It was
  created read-only even when its own plan said a step would post, send or
  save, so the model refused its own work. What a graph may do now follows
  from what the graph says it does.
- Automations made before the approval change no longer stop for approvals
  nobody asked for.
- A notice that needs your attention can always be closed, and closing it
  works. Some notices had no way to dismiss them at all.
- Pressing something now tells you when it did not work, instead of leaving
  you to press again. Notices are also no longer assembled by reading
  sentences — a three-day-old note once became an approval request sitting on
  a run that had already succeeded.

## 0.9.73 — 2026-08-09

This release binds Agentlas OS v1.1.99 at
7524f206532c5c509be316d497781b240be3d487.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- Runs no longer stop to ask for approval. A step that reaches outside used to
  be locked automatically, so most automations halted on their first run and
  waited for someone who was not there. You decide when you build the graph;
  it runs when it runs.
- The review screen before you save now marks every step that goes outside
  without asking, in red. That screen is where the decision is made.
- A step can still be set to ask, and that setting is honoured.
- Simulate still refuses to call steps that change anything outside, and a
  step with no idempotency key is still never retried.

## 0.9.72 — 2026-08-09

This release binds Agentlas OS v1.1.99 at
7524f206532c5c509be316d497781b240be3d487.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- Details is a panel on the right again. What you decide while looking at the
  canvas belongs beside it; the log and the chat, which fill up over time,
  stay underneath. The bottom now holds those two only.
- The card that says a run is waiting on you offers the approval itself. It
  used to offer only Run again, which reaches the same stop, and it called a
  pending decision a failure.
- Approving no longer brings the card back. The screen re-read the run a
  moment before the kernel had written the resume, so the decision you just
  made reappeared as still pending.
- The log writes down what actually happens: each step starting and finishing,
  every tool call, the model in use, and the gap between events.

## 0.9.71 — 2026-08-09

This release binds Agentlas OS v1.1.99 at
7524f206532c5c509be316d497781b240be3d487.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- The automation list shows which automations are waiting on you. A run
  stopped for a decision looked exactly like one running fine, so Run now was
  the obvious thing to press — and it stops at the same place. The row now
  offers the decision instead.
- Schedules read as schedules in the list. It printed the raw `daily-09:00`.
- Watching a run live now tells you why it stopped. The step turned red and
  nothing said anything until you reloaded the screen.

## 0.9.70 — 2026-08-09

This release binds Agentlas OS v1.1.99 at
7524f206532c5c509be316d497781b240be3d487.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- A graph screen now tells you, in one line above the canvas, what just
  happened and what to press. When a run is paused for approval it names the
  step it stopped before and says that approving continues from there.
- Run again now says what it will do. When a stopped run can be picked up
  where it left off, the button reads Continue run instead of Run now, and
  finished steps are not repeated.
- A run waiting on you is no longer listed as a failure. Nothing failed; it
  was waiting.
- The panel below the canvas uses its full width. The step palette and step
  settings were still sized for the old right-hand column, so two thirds of
  the sheet sat empty.
- Add step works while editing. With no validation problems open, the panel
  that holds the palette was not on screen at all, so the button appeared to
  do nothing.
- Small controls are easier to hit, and the duplicate Details heading inside
  the Details tab is gone.
- Stopping a local model run reports why it stopped. It said "This operation
  was aborted" in English; briefly it would also have called a watchdog or
  timeout a cancellation you made.

## 0.9.69 — 2026-08-09

This release binds Agentlas OS v1.1.99 at
7524f206532c5c509be316d497781b240be3d487.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- A run stopped for approval no longer offers to start over. That button could
  only reach the same approval again, so pressing it repeatedly looked like
  approval that never took. The card now points at the step waiting for a
  decision and says plainly that running again stops at the same place.
- Stopping a run says so in your own language. Cancelling a local model run
  surfaced the browser's own "This operation was aborted" text.

## 0.9.68 — 2026-08-09

This release binds Agentlas OS v1.1.99 at
7524f206532c5c509be316d497781b240be3d487.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- Approving a step now approves it. The button people were pressing sat on a
  run-history card that has no step attached, so it could only start the run
  over — which stopped at the same approval again, however many times it was
  pressed. The approval that carries the step is now the one on screen.
- The graph's lower area is one panel with three tabs — Chat, Log, Details —
  the way a terminal keeps its tabs. The separate right-hand column is gone and
  the canvas has its full width back. The same run used to be explained in
  three places at once, in three different wordings, with no way to tell which
  one to act on.
- Details calls for you when a step is waiting on a decision: the tab carries a
  count, and the panel opens on that tab instead of leaving you to find it.
- The button beside the graph's message box sends the message. It used to
  propose a graph change instead, which is not what a button next to a text
  field means.
- The graph's bottom panel uses its full width. Its conversation was still
  sized as the narrow side column it used to be, so text was squeezed into
  300px while the rest of the panel stayed blank.

## 0.9.67 — 2026-08-08

This release binds Agentlas OS v1.1.99 at
7524f206532c5c509be316d497781b240be3d487.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- The project task screen no longer replaces itself with a recovery message.
  One list arriving empty from the app's own internals was enough to throw
  during render and hand the whole chat to the error boundary; a caught
  rejection was guarded but an empty result was not. Lists are now normalized
  where they enter the screen, so a missing roster empties one section instead
  of the page.
- File paths in tool rows are relative to the folder you are working in again.
  The shortening existed and was tested, but the screen never passed it the
  working folder, so it printed the full path from the disk root.
- The graph's bottom panel says what it is. Its guidance line was in the page
  but sized for a taller panel, so it was clipped away and left a bare white
  box between two dividers; a session that cannot be loaded now says so instead
  of showing an empty box with a dead input.
- The graph composer asks in Korean. Its placeholder read "Chat anything" in
  the Korean interface.
- Context compaction is visible in the conversation. When earlier turns are
  folded into a summary, the transcript now shows that boundary instead of a
  status line that scrolls past — the reason a long conversation could seem to
  forget what you said.
- A plan the agent writes renders as a checklist, and a long conversation has
  an outline rail: one tick per request, click to jump back to it.

## 0.9.66 — 2026-08-08

This release binds Agentlas OS v1.1.99 at
7524f206532c5c509be316d497781b240be3d487.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- Tool calls finally say what they did. Every runtime's tool call is normalized
  into one semantic shape before it reaches the screen, so a row can show the
  file that changed with `+23 −1`, the command with its exit code, or the search
  with its file and match counts. Before this the renderer only had opaque JSON
  strings, tool names from one runtime were the only ones it recognized — every
  other runtime's calls fell into "other" — and a shell call had its actual
  command replaced with the words "verification step".
- The host no longer speaks in the agent's voice. Automation summaries and
  "something went wrong while preparing this result" were appended to, or
  assigned over, the answer text, so they read as if the agent had said them.
  Host notices are now their own row with their own severity, and their machine
  detail is folded away.
- Chat spacing comes from what sits next to what. A single uniform gap made a
  person's two consecutive messages as far apart as a change of speaker, and
  scattered twenty tool calls into twenty separate cards. Neighbours now decide:
  consecutive tool calls close up into one block, a reply opens wider than a
  follow-up.
- The turn status line stops twitching. Elapsed time and token counts use
  tabular figures so their width does not change as the numbers do, and the row
  keeps its height when a turn finishes.
- A phone that cannot connect now says why. Relay tunnels were being refused by
  this Desktop with a bare 401 and no log line at all — thirteen in a hundred
  seconds with nothing to read. Every refusal path now records a reason
  (no credential, malformed credential, or unknown/revoked device), every
  revocation records who did it and why, and a refusal that only re-pairing can
  fix stops the retry loop instead of hammering.

## 0.9.65 — 2026-08-08

This release binds Agentlas OS v1.1.99 at
7524f206532c5c509be316d497781b240be3d487.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- An answer is an answer, not the protocol behind it. A team chat could end by
  printing the hidden `<<agentlas-surface>>` block verbatim — raw JSON on
  screen and in the saved transcript — because the step that strips it lived
  on the single-agent path only, and every orchestrated path returns earlier.
  Stripping now happens at the one place every run passes through, so a valid
  surface is shown as the view it was meant to be instead of being pasted as
  text, and an invalid one is never shown at all.
- A local model that breaks down says so as a failure, not as your answer.
  After a tool round-trip collapsed, Ollama replied "The system encountered a
  timeout error … no further function calls are required", and that sentence
  was stored as the result. Local runtimes (Ollama, LM Studio, MLX, and custom
  OpenAI-compatible endpoints) now report empty replies, unconverged tool
  loops, and refusal notices through the same failure marker the CLI runtimes
  use, and cancelling a run is no longer reported as "server unreachable".
- The project chat's opening screen has its design back. Its markup referenced
  styles that did not exist, so it rendered as bare HTML — a heading and a
  list with no card, spacing, or grid. The copy button, the jump-to-latest
  button, the streaming caret, and the stop button were missing styles for the
  same reason and are fixed with it.
- Saving privately to your own Agent Cloud no longer dead-ends. The automatic
  repair pass ran only for public Hub publishing, so the same folder that
  published fine could be refused outright as a private save. Private saves
  now take the same repair path, and the costly model pass runs only when the
  package is actually blocked.
- Work in progress survives leaving the screen. Upload and Telegram connection
  progress lived in the page's own state, so switching menus during a run
  erased the phase, log, and result while the work kept going in the
  background. Both now keep their state outside the view, the way the build
  screen already did.
- The Telegram ports panel stacks instead of crushing itself: the selection,
  the bot name field, and the create button were three columns in a narrow
  side panel and overlapped; they are rows now.
- "Skill injection" is removed from the agent detail screen.
- Releases can be published again. 0.9.64 never shipped: the pre-publish gate
  demanded `desktop-release-assets.json`, a document the publisher itself
  writes later in the same job, so the release failed on evidence that cannot
  exist yet. Build outputs and publisher-derived evidence are separate
  contracts now, each checked in the phase where it exists.

## 0.9.64 — 2026-08-08

This release binds Agentlas OS v1.1.99 at
7524f206532c5c509be316d497781b240be3d487.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- Approving a step actually ends the question. Deciding on an approval used to
  leave the APPROVAL_REQUIRED record in the run snapshot, so live polling
  resurrected the approval card seconds after you answered it — an endless
  loop of the same question. A decision now clears that node's failure from
  the snapshot, and "Approve and continue" does what it says: the run resumes
  immediately from the same checkpoint, so a one-time approval matches too.
- The canvas speaks from one place. Floating status banners ("Saved" and
  friends) covered the canvas and blocked clicks; they are gone. Status,
  errors, action cards (start value, approval, verdict correction, dependency
  repair), and the session conversation now all live in the bottom panel,
  terminal style, with a single input: Enter talks to the session, and the
  button beside it drafts a graph change. The separate session column is gone.
- An edge can be deleted again: select it and press the delete button in its
  panel (or the Delete key). The loop-bound panel that rendered as unstyled
  skeleton HTML now has its real styling.
- Saving no longer rearranges your nodes. The post-save rehydration ran the
  overlap heuristic over the layout you just placed by hand; the canvas is now
  the source of truth right after a save.

## 0.9.63 — 2026-08-07

- Engine completes a package's contract from its own declarations before verify;
  `agent.md`, work brief, sitemap, routing benchmarks, capability eval plan,
  builder interview, research sources, and output example are derived, never invented.
- packageHash is stable across repeat uploads: identity is recorded after the
  package is finished, not before.
- Borrowed agents receive a write command for their own experience store, so
  memory accumulates instead of only being read.

This release binds Agentlas OS v1.1.99 at
7524f206532c5c509be316d497781b240be3d487.
These source gates do not themselves publish a public installer or update
feed; the Releases page stays the authority for what is actually downloadable.

## 0.9.62 — 2026-08-06

This release binds Agentlas OS v1.1.98 at
b8fc76d44dadd2933216ce669d9f53425a606392.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- **Clicking a trigger node no longer rewrites its schedule.** A graph built by
  the interview stores its schedule as a raw cron line; the inspector could not
  read that form, so opening the trigger fell back to a daily-09:00 default —
  the canvas flagged unsaved changes from a mere click, and saving silently
  turned a 20-minute schedule into once a day. The raw form is now read back
  exactly, and a regression gate keeps it that way.
- **The list page reacts the moment you press it.** Turning an automation on
  from the list showed nothing while the activation check ran, and a refusal
  (a missing connection) was swallowed into a generic "status did not change".
  The list now behaves like the canvas: immediate feedback, and the real
  reason when it refuses.

## 0.9.61 — 2026-08-06

This release binds Agentlas OS v1.1.98 at
b8fc76d44dadd2933216ce669d9f53425a606392.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- **Published graphs now have their own shelf in Agent Hub.** A published
  automation graph used to be filed as a 3-credit callable agent whose install
  link was dead — the Hub index dropped the declared "graph" kind, and the
  desktop client folded it the same way. The Hub now shows a Graphs tab; a
  graph card advertises no per-call price, and its one primary action is
  installing it into Agentlas Graph, where it arrives switched off for review.
- **Republishing a graph updates it instead of failing.** Publishing the same
  graph twice died with a revision conflict because the client only knew how to
  create. When the slug already exists and you own it, the publish now targets
  the server's current generation and updates it in place.
- **A quiet model no longer looks dead.** The host now reports "session alive,
  waiting for output" for every CLI runtime while its process is alive — not
  just one of them. A step that thought silently for eight minutes was being
  aborted by the inactivity watchdog even though its runtime was healthy;
  the heartbeat stops the moment the process actually exits, so a hung child
  is still cut exactly as before.
- **A stale "needs attention" card can finally be dismissed.** An old run's
  demand (for example, a re-login notice from a runtime you no longer use)
  stayed on screen with no way to resolve it. Dismissing closes every demand up
  to that point while the runs themselves stay in the history list; a run that
  fails after you dismissed still raises a fresh card, and an unconfirmed
  side-effect can never be dismissed — that one needs your decision.
- **One failure, one surface.** The canvas keeps a top card only for failures
  that carry a human action (approval, judgment correction, dependency repair).
  Informational failures live in the bottom log panel, which now also hosts the
  chat input — no more floating sheet covering the graph.

## 0.9.60 — 2026-08-06

This release binds Agentlas OS v1.1.98 at
b8fc76d44dadd2933216ce669d9f53425a606392.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- **A model saying "I can't answer" is no longer treated as the answer.** When a
  runtime hit its usage limit it replied with a human notice, and because success
  was judged by "some text came back", that notice became the model's answer: the
  healthy runtime behind it was never tried, the notice could become a step's
  output or a chat reply, and the screen told you to rewrite a sentence that was
  never the problem. Runtime results now carry a machine-readable failure; every
  consumer judges by that marker, falls back to the next connected runtime, and
  when everything is exhausted you are shown the runtime's own words — including
  when it resets.
- **An automation's tool mode comes from what its steps declare, not from its
  name.** A drafting graph whose steps only searched the web and saved a file was
  forced onto the screen-driving path because its name mentioned a social site,
  and then could not run without an OS permission it never needed. A graph's
  vocabulary cannot declare screen driving, so a graph is never guessed onto
  that path; name-based judgment remains only for legacy single-prompt
  automations.
- **A built-in ability counts.** A step needing web search demanded a Brave API
  key even though the connected runtime can search the web natively. A
  capability the runtime itself provides now satisfies the requirement; no
  single connector holds activation hostage. Providers that carry your data
  (calendars, sheets) are never silently substituted.
- **Search rank does not hire.** Hub staffing used to install the top search
  result; a Korean word-processor agent ended up assigned to "save a draft
  file". Candidates are now judged for fit against the role's own wording, and
  a slot is left empty rather than filled with the wrong specialist.

## 0.9.59 — 2026-08-06

This release binds Agentlas OS v1.1.98 at
b8fc76d44dadd2933216ce669d9f53425a606392.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- **Saving an automation was failing on every existing install.** A column added
  to the database in an old migration step never reached anyone who had already
  passed that step, so saving died on a missing column. Worse, it died *after*
  the automation had been written: the screen said it could not be saved while
  the automation was left switched **on**, so a schedule you believed had never
  been created would start running. A version-independent check now restores any
  missing column at startup, and an automation that is meant to be off is created
  off rather than created on and switched off a moment later.
- **You can try an automation before turning it on.** It is saved switched off so
  you can look it over — but Run now and Simulate were refused for exactly that
  reason, so the only way to test one was to arm its schedule first. A run you
  start yourself is no longer treated like a queued request from another surface.
- **A stopped run says what actually stopped it.** The run card was replacing the
  recorded reason with a generic sentence, and told you the automation was still
  on even when it was off. When the record already reads as a sentence — "turn on
  Accessibility for Agentlas" — that is what you see.
- **Publishing a graph to the Hub, and installing one, are reachable.** Both paths
  existed but were never exposed to the app, so neither could be done from the
  product. Publish sits on the graph toolbar; install sits above the automation
  list. An installed graph arrives switched off and says so.
- **A graph written in English no longer gets Korean branch labels.** The label a
  branch shows was always built in Korean regardless of language, and that text
  ended up in the public listing, which made publishing to the Hub fail outright.
- **When the model cannot answer, you are told why.** A runtime replying "you've
  hit your weekly limit" was reported as "could not read what to build — describe
  it in one sentence", so people rewrote a sentence that was never the problem,
  and every answer already given was thrown away. The runtime's own message now
  reaches you, and a genuine format error retries instead of ending the interview.

## 0.9.58 — 2026-08-06

This release binds Agentlas OS v1.1.98 at
b8fc76d44dadd2933216ce669d9f53425a606392.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- **A save you can walk back.** Saving a graph only overwrote it, so one bad
  edit while talking it through could take a working automation with it. Every
  save now keeps the version before it, and an earlier version can be restored
  from the graph's toolbar. Restoring is itself a save, so the version you were
  on stays in the list and you can go forward again. A save that changes nothing
  does not add a version.
- **A step that hands over nothing now says so.** A code step that promised a
  value to the next step but returned nothing passed as a success — the run was
  green while the result was empty, the hardest kind of failure to notice. It
  now stops with a reason and offers to have the AI fix the script. A step that
  never promised a value is untouched.
- **What a run costs.** Token usage was counted all along but never read back,
  so an automation running every morning could not tell you what it spends. The
  run card shows it.
- **An automation can call another one by describing it.** Calling a saved
  automation as a step was only possible by drawing it; now it can be asked for
  in words. Only automations that actually exist are accepted, and a graph
  cannot call itself.
- **The Hub publish review reports what it read.** It was returning a verdict it
  never computed — always a pass, never a remark. It now reports only facts:
  what each script imports, what it declared, and whether a step that goes
  outside asks first. The review still runs once, at publish.

## 0.9.57 — 2026-08-06

This release binds Agentlas OS v1.1.98 at
b8fc76d44dadd2933216ce669d9f53425a606392.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- **The canvas reads top to bottom.** Steps flow downward — the direction people
  read an order — and fold into a new column when a chain gets long. A
  fourteen-step graph now fits in 1120×600 instead of trailing off the right
  edge. Connections attach on any of a node's four sides, and a branch splits
  down-left and down-right so both outcomes read in the direction the eye is
  already travelling.

- **Two ports nobody ever used are gone.** Every node carried a failure exit and
  a cleanup exit. Across every saved graph on this machine, not one was ever
  connected — and for good reason: telling you a run failed is already what the
  app does, and clearing a step's temporary files is already automatic. They
  were asking you to draw a line for something that already happens. The kernel
  still runs those paths, so a graph that has them keeps working.

- **You are no longer asked for a pip name.** When a step's code imports a
  Python package that is not installed, the product used to tell you to declare
  the correct pip name — but there is no way for you to know that PIL installs
  as Pillow or sklearn as scikit-learn. The failure now offers to have the AI
  fix that step, since the AI wrote the code.

- **You see the steps as they are decided.** While an automation is being
  written for you, each step appears as soon as it is settled instead of the
  whole plan arriving at the end after a silent wait.

- **The node settings panel follows your language.** Seventy-eight strings were
  Korean regardless of the setting, so half the panel read in one language and
  half in the other. Flow blocks (check, condition, code, output) also moved
  above the agent list in the palette — they were buried under twenty agents.

## 0.9.56 — 2026-08-06

This release binds Agentlas OS v1.1.98 at
b8fc76d44dadd2933216ce669d9f53425a606392.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- **An unattended run cannot ship a result nobody checked.** A weekly sales
  summary computed every week-over-week change as empty and was one approval
  away from writing that into the report. Verification steps were only required
  when a branch repeated, so this graph had none. Now any step that changes
  something outside must be preceded by a check on the value it is about to
  send — unless that value came straight from you, or the graph never leaves
  the machine. Rebuilt from the same request, the automation grades itself on
  seven items, two aimed squarely at that failure.

- **Verification steps are named in your language, and not cut mid-word.** The
  prefix was always Korean, and the text was truncated at a fixed length.

- **A wide graph stays readable.** Fitting the canvas shrank a fourteen-step
  graph until its labels could not be read. Three separate places each fit the
  view with their own settings and the last one won; there is now one rule, and
  it stops shrinking at a readable size and lets you pan.

- **Terminal: `--help` reaches the real help.** `agentlas graph --help` printed
  a two-line stub while the command's own eight-line help was unreachable.

- **Terminal: `graph install --name` works.** The documented flag had never
  worked — its value was appended to the file path.

- **Terminal: `graph show` stops indenting a straight chain.** Fourteen steps
  meant twenty-eight columns of indentation. Depth now marks real branches.

- **Terminal: building a graph follows your language setting.** One Korean word
  in the request flipped the interview to Korean while every other screen
  stayed English.

## 0.9.55 — 2026-08-05

This release binds Agentlas OS v1.1.98 at
b8fc76d44dadd2933216ce669d9f53425a606392.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- **Automatic updates stop refusing themselves.** The updater compared the
  local database schema against the release and held the install permanently
  when it fell outside the declared range — and that code was not retryable, so
  the hold never cleared on its own. Neither direction was reachable in normal
  use: migrations run before the updater reads `user_version`, and they cover
  every version from 1 upward, so the number it sees is always this build's own.
  Across 45 release tags the migration target and the advertised range never
  once disagreed. The only value that ever reached the check came from a
  development build sharing the profile — data newer than the release means a
  newer app is needed, not a blocked one. Desktop apps that version SQLite the
  same way do not gate their updater on it.
- **Hub plugins install by clicking.** The marketplace card's only button copied
  a shell command, so a Desktop user had to open a terminal to install a plugin
  the agent had just recommended; of the Hub catalogue only the handful that
  also shipped in the bundled catalogue could be installed by clicking. Install
  now shows the exact command that will run on this machine, and what still has
  to be filled in afterwards, before anything is registered — a stdio server is
  a local process, and an approval given without seeing the command is not an
  approval. Nothing is installed until that screen is answered, and a plugin
  that ships no connectable server says so instead of quietly succeeding.
- **A tool waiting for approval says so until it is answered.** Attaching a Hub
  plugin during a run leaves a local server registered but switched off, and
  that fact went by once as a line of run output. It is now asked for directly
  from stored state, so it survives a restart and a new conversation, and the
  card carries the command that will run alongside the button that runs it.
- **The same tool under two names counts once.** The Hub and the bundled
  catalogue name several tools differently (`brave-search-mcp` against
  `brave-search`), so an already installed tool was still advertised as
  installable. Neither side's identifiers were changed — renaming either breaks
  installed rows or outbound links — only the comparison is normalised.

- **Code steps now receive every value they read.** A graph step written as code
  asks for the values it needs, but only the one value declared as its input
  ever arrived. The kernel recognised `vars.x` and `vars["x"]` and missed
  `vars.get("x")` — the ordinary way to read a dictionary in Python, and
  therefore the way these scripts are written. Every other value silently became
  an empty string, so the script did not fail; it produced a weaker result, and
  the checklist that grades the run then passed it on that weaker evidence.
  Values read only from code were invisible in the same way when deciding what a
  graph must be given at start, so a graph could run with a hole in it and never
  ask. Both paths now derive from one shared rule, and a gate refuses any second
  copy of it.

- **A graph can be handed to someone else.** Graphs publish to the Hub and
  install from it. Fields named as credentials are replaced with vault
  placeholders; a credential-shaped value in a field we cannot name blocks the
  export rather than being quietly stripped. Model pins become tier hints so the
  graph runs on the recipient's own models, and local user paths are removed.
  Installing lists what is still empty — vault keys, agent slots, MCP servers —
  instead of reporting success.

- **An installed graph carries no approvals.** Approvals belong to the machine
  that granted them, so a graph someone hands you cannot arrive already
  permitted to post, send, or write on your behalf. Outward steps stay locked
  until you approve them here.

- **Hourly schedules stay hourly.** A schedule written as a bare cron expression
  was not recognised and silently degraded to daily.

## 0.9.54 — 2026-08-04

This release binds Agentlas OS v1.1.97 at
17c2d127c39d45927d8743ceb945516ae89a7f76.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- **Updates stop re-downloading the whole app.** Differential updates have never
  engaged on macOS: every release pulled the full ~340MB, for every user, and
  the cause was ours. electron-updater computes a differential download against
  a fixed name at the cache root, and our stale-artifact sweep deleted that file
  along with the payload — including on the success path, so every completed
  update destroyed the baseline the next one needed. The log said so three times
  running. The sweep still discards everything it cannot trust; only an accepted
  install now keeps the baseline it just proved.

## 0.9.53 — 2026-08-04

This release binds Agentlas OS v1.1.97 at
17c2d127c39d45927d8743ceb945516ae89a7f76.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- **A second launch says why no window appeared.** Failing to take the
  single-instance lock exited with code 0 and no output at all. That is right
  only when a live first instance raises its window; when the lock is held by a
  dead process or a different build, launching the app looks like it did
  nothing, and the exit code reports success.

## 0.9.52 — 2026-08-03

This release binds Agentlas OS v1.1.97 at
17c2d127c39d45927d8743ceb945516ae89a7f76.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- **The on-call pool has no rank and no lead.** The orchestrator is the session
  LLM designated on the dashboard; it is not pinned to the project and calls
  whichever project agents it needs. The org chart asserted the opposite three
  ways at once: the first member was drawn as a controller with the others
  indented beneath it as children, later members were labelled "1순위 / 2순위
  선호 인력", and every row carried buttons to reorder that rank. Only the
  empty state told the truth, and it is the one part a user with agents never
  sees. Members are now equal siblings and the reorder buttons are gone.
- **Standalone agents stop reading as the last team's members.** The roster
  library rendered them in a container with no style of its own, right after
  the team blocks, so they inherited the team members' indentation and appeared
  to hang off whichever team was last.

## 0.9.51 — 2026-08-03

This release binds Agentlas OS v1.1.97 at
17c2d127c39d45927d8743ceb945516ae89a7f76.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- **Hub search says which query is running.** Hub search takes ten to fifteen
  seconds, and only the fallback path had a loading state. Typing a new query
  left the previous query's cards on screen, unchanged and unmarked, for the
  whole wait — not merely silence, but the wrong result set presented as the
  answer. The results panel now names the query being run and says the cards
  below are still the previous ones.
- **Open Work no longer reads as a setting.** The control that leaves the One
  conversation for the team, files, tools, and run history sat unmarked as the
  last button of the utilities nav, sharing exact styling with the language
  toggle. It now carries the weight of a destination.

## 0.9.50 — 2026-08-03

This release binds Agentlas OS v1.1.97 at
17c2d127c39d45927d8743ceb945516ae89a7f76.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- **Your phone stays paired.** Measured on a real machine before this release:
  39 paired devices, 0 of them still usable. Five paths revoked every paired
  phone, and four of them fired during entirely normal operation — a plain
  30-day session expiry with no renewal path, any sign-in including the same
  account signing back in, every boot while signed out, and any transient
  failure of the account check that runs on every phone connection. One relay
  hiccup destroyed a pairing permanently and the only cure was scanning a new
  QR. The cause was treating "we could not prove who this Desktop is" as "this
  Desktop belongs to someone else". Revocation now requires proof: only a
  workspace that is provably different loses its credentials. Signing out stops
  serving phones instead of deleting them, so signing back in brings every
  pairing back exactly as it was.
- **A refused phone says which problem it hit.** Every refusal used to be the
  same bare 401, so a phone that simply needed re-pairing looked identical to
  one hitting a cloud outage, a closed account, or a signed-out Desktop — and
  it retried forever instead of telling anyone. Each case now travels with its
  own reason, and pairings created before account binding shipped ask to be set
  up again instead of failing silently.
- **Remote access failures leave evidence.** The Cloud Relay tunnel logged
  nothing at all, so a command from your phone that never arrived left no trace
  on either machine. Every tunnel close now names its cause and whether the
  local hop was reached, and rejected connections report their status.
- **The MCP tools screen stops claiming nothing is connected.** The empty state
  and the first 10-15 seconds of loading were pixel-identical, so opening the
  screen to check plugin status showed "no tools connected" and then silently
  swapped in five real tool cards. First load now has its own wording.
- **The first-run button stays reachable.** Pressing Get Started relabelled the
  button and then nothing moved for nine to eleven seconds, with no spinner and
  no cancel. It also carried `disabled`, which removed it from the tab order, so
  a keyboard-only user could not operate the only control on the first screen.

## 0.9.49 — 2026-08-03

This release binds Agentlas OS v1.1.97 at
17c2d127c39d45927d8743ceb945516ae89a7f76.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- **The Dashboard and Settings stop disagreeing about the same engine.** The
  run-readiness row for Agentlas OS sat on "update verification is in progress"
  indefinitely — through a 30-minute session and after pressing Run checks —
  while Settings said that exact engine version was current. A bundled engine is
  pinned to the app and has no update journal by design, and the absence of one
  was being read as a check still running, so nothing would ever arrive to
  resolve it. Absence now reports the settled truth: the engine is pinned to
  this app.
- **The version panel says which thing is up to date.** "최신 버전입니다" sat
  directly beneath a warning about the bundled engine with no scope on either,
  so the block read as an error. The app line now names the app, and the engine
  note points at the Update engine control already sitting above it instead of
  warning that features may quietly disappear with no action attached.

## 0.9.48 — 2026-08-03

This release binds Agentlas OS v1.1.97 at
17c2d127c39d45927d8743ceb945516ae89a7f76.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- **A failed update stops being a dead end.** A native handoff that ended
  without replacing the app was journalled as `install-not-applied`, a state
  with no retry deadline and no branch that could reach it — so the app settled
  on "업데이트가 적용되지 않았습니다", re-downloaded the full package on every
  launch, and waited for a manual reinstall. It now ages out on a bounded
  backoff and heals itself, while still refusing to re-pull a failed target on
  the very next check. Updates also no longer pause writers or abandon a pending
  install because a convenience backup went missing: automations and sessions
  keep running through an update, and the local database is trusted.
- **Answers appear without leaving the screen.** Reconciliation was gated on
  runs this window started itself, so a reply produced by an automation, a
  schedule, the phone, another window, or a run already in flight sat in the
  database until the user navigated away and back.
- **A past failure stops claiming the present.** An automation that has since
  completed three times kept showing "확인 필요" from an older partial run.
  Only failures after the most recent success count as the current state; the
  older run stays in the history.
- **A project has an on-call pool, not a controller.** The first agent was
  labelled "책임자 · 프로젝트 컨트롤러" and the rest ranked "N순위 선호 인력"
  with reorder controls, and the copy asserted that this controller splits up
  every task. There is no controller agent: the orchestrator LLM chosen on the
  dashboard does that, drawing on the project's agents first and borrowing only
  for what they cannot cover. Those agents carry no ranking.
- **Switching models hands the conversation over.** The session fingerprint left
  the model out, so a BYOK model change resumed the previous model's session — a
  false resume. A model change now starts a fresh session seeded with the
  compacted conversation, so the thread continues instead of being replayed into
  a session that cannot own it.
- **Imported teams stop disclosing themselves,** single agents stop appearing as
  members of the last expanded team, and packaged builds stop logging a dock
  icon warning for a path that cannot exist in a packaged build.

## 0.9.47 — 2026-08-02

This release binds Agentlas OS v1.1.95 at
1e94a67558734f42a93c0353fa0ceddb57996d83.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- **Automatic recovery closes on the original outcome.** A successful process
  exit is no longer enough: Main binds the original failure, the recovery run,
  and the actual assistant result, then asks One for a semantic outcome
  assessment and records the decision before retrying or stopping.
- **Mobile pairing follows live account authority.** Each authenticated bridge
  connection revalidates the paired Agentlas account and revokes stale device
  authority when that account is no longer active.
- **Mobile One preserves explicit orchestration choices.** Goal, Plan, Network,
  and Live travel as structured turn options; leaving them untouched continues
  to mean that One decides rather than turning capabilities off.

## 0.9.46 — 2026-08-02

This release binds Agentlas OS v1.1.95 at
1e94a67558734f42a93c0353fa0ceddb57996d83.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- **One results stay in One unless a real Project owns the work.** Projectless
  One tasks can no longer reopen as global Work chats with no source, team, or
  project identity. Old deep links return to the exact One task instead.
- **Results end with useful next steps, not dismissal buttons.** The fixed
  `Finish here`, `View original`, and fallback details actions are removed.
  Controller-authored follow-ups continue the same task only when they are
  concrete and supported by the result; research and strategy results require
  an actionable recommendation, comparison, launch checklist, and next steps.
- **Antigravity exposes its real model menu.** Dashboard detection reads
  `agy models`, preserves the selected model, and shows the available Gemini,
  Claude, and other Antigravity-hosted model names instead of only
  `Subscription default`.

## 0.9.45 — 2026-08-02

This release binds Agentlas OS v1.1.92 at
2eb39adf572bc3e235866002b3143936240f76bc.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- **Antigravity is treated as the working Gemini runtime, not an error.** When
  `agy` is installed Agentlas selects it before the retired Gemini CLI, labels
  the Dashboard card Antigravity, and shows a normal connected state. The
  legacy Gemini usage adapter's unsupported-client receipt no longer paints a
  working Antigravity connection red; usage remains available in Antigravity.

## 0.9.44 — 2026-08-02

This release binds Agentlas OS v1.1.92 at
2eb39adf572bc3e235866002b3143936240f76bc.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- **Completed Work shows the result, not the machinery.** Legacy conversations
  that persisted internal progress now open at their final completion section;
  shell launch blocks, localhost links, and absolute user paths no longer leak
  into the novice-facing transcript.
- Restored project-folder notices show only the folder name, and their close
  control has an accurate accessible label instead of appearing as a new-chat
  action.
- Existing project task titles remain concise summaries after restart while the
  original request, run evidence, and local paths stay available to the runtime
  without becoming UI chrome.

## 0.9.43 — 2026-08-02

This release binds Agentlas OS v1.1.92 at
2eb39adf572bc3e235866002b3143936240f76bc.
These source gates do not themselves publish a release; the Releases page
stays the authority for what is actually downloadable.

- **Project staffing now reads as an organization, not a system-agent dump.**
  The complete callable Local, owner Cloud, and bookmarked Hub roster is grouped
  by team; internal role cells stay behind their controller; the first saved
  member owns the project while later members remain preferences for automatic
  WorkOrder staffing and Network gap filling.
- **Work labels and controls match the orchestration model.** The first request
  immediately replaces the `New task` placeholder with its concise task title,
  project Work exposes no manual app/swarm/live/Stormbreaker toggles, and `@`
  remains an optional one-turn override without changing session ownership.
- **Role defaults are one controller to many workers.** Dashboard rows are
  ordered model fallbacks shared by one Orchestrator and N Worker executions;
  candidate rows no longer imply that a single worker slot is currently in use.
- Project conversations suppress raw runtime payloads and internal agent status
  strings, completed runs use their latest verified result, and observed task
  participants are projected from actual run evidence.

## 0.9.42 — 2026-08-01

This release binds Agentlas OS v1.1.92 at
2eb39adf572bc3e235866002b3143936240f76bc.
Passing the source gates does not prove a GitHub release or installer; the
Releases page stays the authority for what is actually downloadable.

- **One and Work keep one durable owner.** The retired chat-level hired-agent
  roster and session agent-switch bridge are removed. One remains the sole One
  controller, while Work remains owned by the first ordered project agent.
- **Additional agents are turn-scoped.** Explicit `@` selections and validated
  task-force targets apply only to the current turn and are not silently saved
  or reinjected into later requests.
- **Upgrade and Mobile projections match the same contract.** Legacy hired
  roster data is cleared during schema 86 migration, Mobile no longer projects
  that retired state, and updater compatibility now advertises schema 86.
- **One no longer invents semantic decisions.** Recovery, request intent,
  memory intent, decision risk, completion claims, team need, and result-layout
  selection now require a connected-model verdict. Unavailable judgment is an
  explicit fail-closed state rather than a keyword, regex, or fixed-label guess.
- **Observed failures do not rewrite an agent.** Automation still records
  recovery evidence and promotes verified experience, but deterministic error
  strings and counters no longer author or auto-apply prompt changes. Earlier
  auto-applied entries are identified as legacy records with an undo action.
- **Startup and readiness facts stay honest.** The selected runtime has a
  credential-free continuity mirror for tool-free recovery when the operational
  store cannot open, and Dashboard distinguishes checking, connected, and
  user-installed plugin states without blaming Desktop-owned capabilities.
- **Recovery stays inside the product flow.** Consequential One decisions open
  in a model-owned bottom sheet, customer-facing failures stay free of raw
  runtime details, and transient update handoff failures retry without leaving
  an installed user stranded between versions.
- **Project navigation and runtime priorities are easier to recover.** Project
  detail and Work provide a direct Dashboard return, project folders restore
  with their project identity, and Dashboard's high-contrast Auto control keeps
  the ordered orchestrator and worker priorities after restart.
- Production dependencies were refreshed without changing the model ownership
  contract, and the shipped dependency tree now has no known audit findings.
- Project-first Work, exact pointer drag-and-drop, controller binding, completed
  run receipts, and the absence of internal agent slugs were rechecked in an
  isolated production Electron profile.

## 0.9.41 — 2026-08-01

This release binds Agentlas OS v1.1.92 at
2eb39adf572bc3e235866002b3143936240f76bc.
Passing the source gates does not prove a GitHub release or installer; the
Releases page stays the authority for what is actually downloadable.

- **Mobile Work preserves project ownership.** A created task returns its
  resolved controller, an existing project task cannot be moved to another
  project, and its project connection cannot be cleared through the generic
  workspace action.
- Retired Agent Group-era Cloud combination projections and adapters are gone
  from the Mobile Bridge contract instead of remaining as unreachable product
  vocabulary.

## 0.9.40 — 2026-08-01

This release binds Agentlas OS v1.1.92 at
2eb39adf572bc3e235866002b3143936240f76bc.
Passing the source gates does not prove a GitHub release or installer; the
Releases page stays the authority for what is actually downloadable.

- **Work now starts from a project.** Workspace opens the project list, and
  each project keeps its source, instructions, ordered team, tasks, and memory
  together. Retired global chat and Agent Group entries are no longer product
  routes.
- **Team ownership is explicit.** People add and order project agents
  themselves; the first agent controls project tasks and later agents join as
  turn-scoped helpers. Dashboard orchestrator and worker priorities can be
  reordered and persist across restarts.
- **One remains the single conversation controller.** Calling several agents
  with `@` adds them for one turn without replacing One, and optional run
  controls clearly leave the decision to One when untouched.
- **Automations keep their own sessions.** The automation workspace presents
  sessions, conversation, graph, and inspector as one flow, requires an
  explicit target, and does not create an unrelated global conversation.
- **The redesigned flows survive real desktop use.** Pointer drag-and-drop,
  project creation drafts, immediate task-sidebar refresh, narrow-window
  inspectors, saved-project compatibility, and customer-safe run receipts were
  verified in the packaged Electron surface.

## 0.9.39 — 2026-08-01

This release binds Agentlas OS v1.1.91 at
791e69116ce58f867db47f2bb1bc896fcd46c62e.
Passing the source gates does not prove a GitHub release or installer; the
Releases page stays the authority for what is actually downloadable.

- **The automatic post-update repair keeps working.** 0.9.38 added a repair that
  restarts Agentlas once if the first boot after an update fails, guarded by a
  marker file so it cannot loop. Clearing that marker on a healthy start was
  missing, so the repair would have run once and then disabled itself for good.

## 0.9.38 — 2026-08-01

This release binds Agentlas OS v1.1.91 at
791e69116ce58f867db47f2bb1bc896fcd46c62e.
Passing the source gates does not prove a GitHub release or installer; the
Releases page stays the authority for what is actually downloadable.

- **Updates recover on their own instead of stranding you.** The pre-install
  recovery copy was a precondition for updating, so a transient disk error
  while copying it cancelled the update outright — four times in a row on a
  real machine. The copy, the writer pause, and the install journal are now
  best effort: any of them can fail and the update still installs.
- **A failed update no longer freezes your version.** Startup used to skip
  arming the update timer whenever a hold was active, and nothing re-armed it,
  so one failed install meant no further updates were ever seen. Holds now
  expire and the next check resumes from a clean state.
- **A failed first boot after an update repairs itself.** Instead of a dialog
  asking you to go find a database copy and then quitting, Agentlas discards
  the pending install and restarts once on its own.
- **The "check the preserved local recovery copy" dead end is gone.** Its
  banner, settings row, and status chip were removed; no update state asks you
  to open a database file.

What actually protects your data during a schema change is unchanged: every
migration runs inside a transaction, and the previous app version is retained
by the native updater.

## 0.9.37 — 2026-07-31

This release binds Agentlas OS v1.1.91 at
791e69116ce58f867db47f2bb1bc896fcd46c62e.
Passing the source gates does not prove a GitHub release or installer; the
Releases page stays the authority for what is actually downloadable.

0.9.36 built these changes but stopped at the update-feed promotion step, so
they were never delivered as a complete release. 0.9.37 carries the same work
and publishes it properly.

- **One finishes the job instead of reporting that it stopped.** A run that
  ends early is now diagnosed and retried by One itself with a changed
  approach, up to two automatic attempts, and the person is involved only
  when retrying cannot help or would be unsafe. A run that may already have
  acted outside the app is never repeated automatically, because there is no
  idempotency key that could collapse a duplicate send.
- **The judgment engine reaches the model again on CLI runtimes.** It asked
  for a boundary that every CLI refuses, so on Claude Code, Codex, Gemini,
  and Grok every verdict silently fell back to its conservative default —
  indistinguishable from a real decision. Judgment now requests tool-free
  isolation, which is the stricter boundary, and uses any connected runtime
  that can prove it.
- **One no longer quotes its own words back as yours.** Prompts One sends on
  the user's behalf are recorded as system turns, so reopening a conversation
  cannot show product wording as something the person typed, and such a
  prompt never becomes the conversation title.
- **Creating a site shows what is actually happening.** Progress from the
  design team now reaches the home view for the whole run instead of being
  discarded until the first screen lands, live stage names replace a fixed
  sentence, and a failed create keeps its reason and a retry on screen rather
  than flashing a toast that disappears.
- **Build refuses to reuse a stale package.** Package reuse is blocked when
  the captured build no longer matches the session it belongs to.

## 0.9.36 — 2026-07-31

This release binds Agentlas OS v1.1.91 at
791e69116ce58f867db47f2bb1bc896fcd46c62e.
Passing the source gates does not prove a GitHub release or installer; the
Releases page stays the authority for what is actually downloadable.

- **Build asks before it allocates or connects.** The first user-visible turn
  now confirms the outcome, inputs, operating context, and authority boundary.
  Runtime selection and MCP review begin only after the user answers.
- **Build's visible pipeline matches what the product is actually doing.**
  Customer copy distinguishes brief confirmation, model choice, MCP review,
  research, generation, verification, and delivery without exposing internal
  `hep-build` or terminal protocol text.
- **A completed build remains visible after navigation.** Cleanup tolerates an
  older or temporarily missing preload progress bridge, so leaving Build cannot
  crash Dashboard or make a newly registered agent appear to have vanished.
- **A disabled Build start action explains the real blocker.** Runtime quota or
  availability guidance now takes priority over an older success message such
  as “Output folder selected.”
- **Filtered engine events stay out of detailed progress.** Hidden tool and
  protocol events no longer reappear as repeated, meaningless “next stage”
  rows while the package is being generated.
- **Desktop no longer waits for local-model discovery before opening.** The
  launch-time Agentlas OS updater skips a resident-judge probe it never uses,
  while real OS task launches keep the same model-selection behavior.
- **Optional service restore no longer hides the Desktop window.** Mobile
  Bridge and Telegram restore independently after the local customer surface
  and core helpers are started, so an unavailable integration cannot look like
  an app that never launched or hold back another local feature.
- **One hides machine envelopes at the customer display boundary.** Proactive
  cards, task titles, and conversation titles extract a human title from valid
  structured data and replace unreadable system payloads with a localized
  neutral label.
- **One no longer quotes its own recovery prompts as the customer.** Automatic
  retry and connection-recovery turns remain in model context as system turns,
  use a short localized activity label in the transcript, and cannot become the
  conversation title.
- **One keeps failures useful without leaking machine output.** A short,
  customer-safe cause can be expanded when available; JSON envelopes, stack
  traces, terminal output, secrets, and local paths remain hidden.
- **Sites creation no longer looks frozen or silently fails.** The landing view
  follows the actual team phase and feedback during generation, preserves the
  failed brief and reason, and retries the same project instead of leaving an
  empty duplicate behind.
- The transient updater recovery added in 0.9.35 remains unchanged.

## 0.9.35 — 2026-07-31

This release binds Agentlas OS v1.1.91 at
791e69116ce58f867db47f2bb1bc896fcd46c62e.
Passing the source gates does not prove a GitHub release or installer; the
Releases page stays the authority for what is actually downloadable.

- **A transient native updater failure can no longer strand later releases.**
  Localized or otherwise unfamiliar Squirrel/macOS handoff errors are retried
  instead of becoming a permanent target block.
- **Agentlas relaunches after a retryable late install failure.** If
  `quitAndInstall` has already begun shutting down the current process when the
  native helper fails, a fresh app process is armed before normal quit
  continues. The next startup clears stale payload state and resumes the signed
  update channel automatically.
- Official application identity and release-signature verification remain in
  place; the removed behavior is the permanent pause caused by one transient
  native error.

## 0.9.34 — 2026-07-31

This release binds Agentlas OS v1.1.91 at
791e69116ce58f867db47f2bb1bc896fcd46c62e.
Passing the source gates does not prove a GitHub release or installer; the
Releases page stays the authority for what is actually downloadable.

- **Desktop embeds the exact Agentlas OS release.** The visible working set
  returned by `context.impact` and `context.slice` stays below the 16 KB UX
  bound with explicit omission counts.
- **The One and Build UX fixes remain unchanged.** Dialog sequencing, tour
  scroll restoration, localized starter briefs, correlated Cloud-save
  progress, and customer-safe runtime presentation continue from 0.9.32.

## 0.9.33 — 2026-07-31

This release binds Agentlas OS v1.1.89 at
40da1f0236bccf47ce86594edbbefb05123496bc.
Passing the source gates does not prove a GitHub release or installer; the
Releases page stays the authority for what is actually downloadable.

- **Desktop now embeds the same Agentlas OS release used by current Codex
  testing.** Context Map results keep the requested answer prominent instead of
  repeating local bootstrap diagnostics, and a stale verification map explains
  the exact `refresh=true` recovery.
- **The One and Build UX fixes from 0.9.32 remain the release baseline.** Dialog
  sequencing, tour scroll restoration, localized starter briefs, correlated
  Cloud-save progress, and customer-safe runtime presentation are unchanged.

## 0.9.32 — 2026-07-31

This release binds Agentlas OS v1.1.88 at
9b0248beb6f8728e58421b14f0c9b749bc24b66d.
Passing the source gates does not prove a GitHub release or installer; the
Releases page stays the authority for what is actually downloadable.

- **One no longer stacks two first-run dialogs.** The dashboard tour waits for
  the One feature introduction to finish, so navigation from One to Work has
  one clear decision at a time.
- **Guided tours return the user to where they started.** Opening a tour may
  bring its target into view, but Skip, close, and completion restore every
  affected scroll container instead of leaving the page displaced.
- **Build starters follow the interface language.** English starter cards write
  natural English briefs and Korean starter cards write Korean briefs.
- **Cloud save shows the real upload stage.** Build carries a correlated
  progress ID through the existing Main/preload contract and renders
  customer-safe upload, verification, and completion status.
- **The embedded engine and independent Terminal converge on current releases.**
  Desktop carries Agentlas OS 1.1.88, while the external `agentlas` command
  remains owned by Agentlas Terminal.

## 0.9.31 — 2026-07-31

This release binds Agentlas OS v1.1.84 at
0ed5dcd7bd4ac411c42aff64a7fb7ac7d16c6389.
Passing the source gates does not prove a GitHub release or installer; the
Releases page stays the authority for what is actually downloadable.

- **One says who was selected without pretending they already worked.** The
  prepared state names the selected local agents and roles; participation is
  claimed only after an attributed runtime event proves it.
- **Internal envelopes stay internal.** Raw JSON, tool, terminal, MCP, runtime,
  and partial-system output is filtered from customer-facing One and Build
  progress.
- **Agent Build asks before it acts.** Four plain-language questions establish
  the outcome, available input, intended use, and authority boundary before the
  first model turn.
- **A successful build registers once and opens the exact result.** Completed
  agents and teams are added automatically, the registration receipt identifies
  the created entity, and the final action opens My Agents or the organization
  chart without a duplicate import.
- **Failures give a next step.** Build errors are classified into actionable,
  customer-safe recovery guidance instead of exposing an internal engine
  message.

## 0.9.30 — 2026-07-30

This release binds Agentlas OS v1.1.83 at
3defe45b137fea36e7b04ae3087fd7e56990a365.
Passing the source gates does not prove a published release; the Releases page
stays the authority for what is actually downloadable.

- **One speaks like a product, not a terminal.** Raw JSON and internal system
  text are rendered as customer-safe results, Hub search refuses opaque
  low-confidence matches, and stopped work is shown as stopped rather than
  completed.
- **Agent Build asks before it builds and keeps the work.** The first turn
  gathers three product decisions, progress stays visible without exposing an
  internal shell, and a stopped or failed build can resume from its preserved
  workspace instead of starting over.
- **Built agents land where people expect.** Successful builds register into My
  Agents and the selected organization path, with an explicit recovery action
  when registration needs attention.
- **Navigation and confirmation flows are complete.** One task routes survive
  Work round-trips, collapsed navigation is keyboard-safe, ambiguous
  confirmations expose real choices, and the optional mobile guide explains
  its data boundary before opening Settings.

## 0.9.29 — 2026-07-29

This release binds Agentlas OS v1.1.83 at
3defe45b137fea36e7b04ae3087fd7e56990a365.
Passing the source gates does not prove a published release; the Releases page
stays the authority for what is actually downloadable.

- **Agent Cloud conflicts now explain the real next step.** A first save from a
  folder with no local receipt is distinguished from a genuinely stale saved
  revision, so the app no longer blames another machine for every `412`.
  Conflict messages include the server asset identity and tell the owner
  whether to restore once or compare a newer copy.
- **The bundled engine moves to v1.1.83.** Project recall can regenerate a stale
  local corpus from every supported Agentlas surface while keeping the
  immutable runtime pin aligned across macOS, Windows, and Linux release jobs.
  Build, upload, and Workforce fallback paths now use the same routing-card and
  normalized WorkOrder contract as the current Agentlas OS release.

## 0.9.28 — 2026-07-29

This release binds Agentlas OS v1.1.76 at e3d3a9085d087af504964fb5e11f09652e582161.

Passing the source gates does not prove a published release; the Releases page
stays the authority for what is actually downloadable.

- **Bundled engine moves to v1.1.76.** A credential is now identified by where it
  lives rather than by a word in its filename, so a package stops being blocked
  for shipping its own design tokens, and upload widens `allowRead` to the
  context its agent cards declare as required.
- **Carries v1.1.75 as well:** upload corrects an entity type its package
  contradicts, so a team is no longer published and billed as a single agent, and
  Codex regains an upload entrypoint through the `hephaestus-upload` skill.

## 0.9.27 — 2026-07-28

This release binds Agentlas OS v1.1.76 at e3d3a9085d087af504964fb5e11f09652e582161.
This changelog entry describes source readiness and does not prove a published
release.

- **A Workforce preflight failure no longer takes every other engine feature
  with it.** A rejected engine disappeared from runtime resolution itself, so
  one capability check killed Build, security scan, publish, context slice,
  career graph, project bootstrap, the ontology runtime and doctor for the rest
  of the process, with no way back. Rejection is opt-in now and only the check
  that recorded it acts on it — an engine missing five Workforce tools builds
  and scans perfectly well.
- **An engine release no longer stops a deployed Desktop.** The protocol check
  blocks on capability only: missing required tools still refuse, value drift is
  logged and allowed, added tools are fine. Release preflight stays strict, so
  a real contract change is found at build time instead of on a user's machine.
- **One's briefing actions do something.** The reserve/claim/fail lifecycle was
  complete but the renderer never called `startAction`, so the button only
  navigated. It now prepares, asks, then starts — reading only, and asking
  first, because the contract requires explicit confirmation.
- **Hub agent calls survive a prompt that starts with `-`.** The prompt went as
  a positional argument and argparse ate it; it goes through the engine's own
  `--context` now.
- **Publish and security scan stop going silent.** Both could run for minutes
  with no signal at all — the progress callbacks existed with zero callers.
  Publish also no longer opens its own browser mid-run; Settings shows the
  engine account state and signs in once, deliberately.
- **Workforce flags survive One's prompt round-trip.** `--benchmark` and
  `--legacy` were dropped and `--stormbreaker` leaked into the goal string and
  reached search literally.
- **Allocation receipts carry real token usage.** The adapter read output tokens
  and discarded input and cache tokens, so cost telemetry was always empty.
- **A cloned repository's `.env` can no longer redirect a child CLI's provider
  endpoint.** The Terminal fix from 2026-07-27 had never been ported here.
- Settings shows which Agentlas OS is attached and can update it; the bundled
  engine advances to v1.1.73.
- `targetSchemaVersion` catches up to migration target 81. Shipping 81 while
  declaring 79 would have blocked every update after first launch.

## 0.9.26 — 2026-07-27

This release binds Agentlas OS v1.1.73 at e36f4829f908e15dd64286cf5808d8941c0f54ef.
This changelog entry describes source readiness and does not prove a published
release.

### Fixed

- Build no longer goes silent for minutes at a time. Liveness is now owned by
  the host instead of the model: while a builder turn is in flight, Desktop
  emits its own heartbeat carrying the elapsed time, the last thing the engine
  actually did, and how long the engine itself has been quiet. Previously the
  Build Log stopped dead at "Calling Codex CLI…" and a healthy build was
  indistinguishable from a hang.
- Codex reasoning is reported again. codex 0.145 emits no `reasoning` item
  events at all, so the "Thinking…" signal and its 20-second heartbeat never
  started on that runtime. The turn's own start now opens the reasoning span,
  and the first message or tool call closes it.
- Codex warnings and errors reach the user. `error` items (hook trust, skills
  context budget, tool failures) were dropped on the floor by the event router
  and never appeared anywhere in the app.
- A running Build now has a status bar that stays on screen. It is pinned above
  the scroll, so scrolling to the log no longer hides the only proof the build
  is alive, and it says whose turn it is — the engine's or yours.
- The Build stage clock no longer counts from when the page was opened. It was
  seeded at mount, so a build started later claimed however many minutes the
  window had been sitting idle.
- Uploading to Agent Cloud or the public Hub shows what it is doing. The
  packager already computed every phase — cleaning, routing card, auto-fixing
  blockers, scanning, packaging, review, upload, receipt — and offered them
  through an `onStage` callback that had no callers at all. Those phases are now
  wired to the upload screen as a live timeline with an elapsed clock.
- A pending update whose recovery copies cannot be verified no longer bricks the
  app. Startup threw at the same line on every launch, so the app could not be
  opened again without deleting a file by hand; the blocked install is now
  abandoned and quarantined, and startup continues. Journal validity also no
  longer depends on user-facing wording — editing or translating any of the
  thirteen display strings used to invalidate every journal the previous release
  had written, making a pending install read as corrupt.

This release binds Agentlas OS v1.1.72 at aaadb2267e25b0fecb77d9d8c7f358c2b7aaeecf.
This changelog entry describes source readiness and does not prove a published
release.

### Changed

- One's English first-run headline now reads "Build a version of you that
  works. Then you rest." The Korean headline is unchanged.

### Fixed

- An automation stopped by `owner_only` or `insufficient_credits` no longer
  tells the person their sign-in expired. Neither refusal is recoverable by
  reconnecting, so the previous copy sent readers into repeated pointless
  reconnect attempts. Each now states its actual cause: a Cloud capability
  restricted to another owner's account, or exhausted Hub credits that need a
  top-up.
- An `owner_only` refusal no longer promises an automatic retry. It is a
  permanent refusal for this account, so the follow-up line now says the
  automation target or the signed-in account has to change instead.
- `owner_only` is described as a Cloud owner-account restriction rather than a
  Hub one; the public Hub has no per-owner lock.

## 0.9.24 — 2026-07-27

This release binds Agentlas OS v1.1.72 at aaadb2267e25b0fecb77d9d8c7f358c2b7aaeecf.
This changelog entry describes source readiness and does not prove a published
release.

### Changed

- Binds Agentlas OS v1.1.72: the workforce résumé (workforce card block)
  standard arrives across build, packaging, and upload. Card lint derives a
  deterministic minimal block for auto-built agents and warns instead of
  blocking; hub registration enforces the standard with a repair guide the
  submitter's own model uses to fix and resubmit. The upload flow surfaces
  that guide verbatim.

## 0.9.23 — 2026-07-27

### Fixed

- The project detail timeline now projects each completed task as at most two
  short outcome sentences instead of rendering a stored turn summary or chat
  reply nearly verbatim. Existing rows are compacted at the timeline read
  boundary, so PM Soul, Sitemap, Code Map, memory storage, and memory embeddings
  remain unchanged. Deleted chats retain their unavailable state, while live
  entries continue to open the exact conversation position.
- One's first-run screen now shows the Korean headline as two deliberate clauses
  without orphaning the final word, and the unsolicited explanatory paragraph
  below the headline has been removed.

This release binds Agentlas OS v1.1.67 at 04258b7541f604479dc04279146a506e363ad85e.
This changelog entry describes source readiness and does not prove a published
Desktop installer or update feed.

## 0.9.22 — 2026-07-26

### Fixed

- Project refresh now succeeds only after the installed Core command exits
  successfully and a canonical Code Map v2 with definition and reverse-reference
  indexes exists. Starting a background process is no longer treated as proof.
- The first writable turn refreshes Code Map and functional Sitemap together
  before either is summarized. Legacy fallback output is normalized to Code Map
  v2, while read-only turns continue to avoid creating project-local state.
- Runtime injection is receipted independently for Context Slice, Code Map, and
  Sitemap, so product telemetry can distinguish an artifact on disk from
  context actually supplied to a runner.

This release binds Agentlas OS v1.1.67 at 04258b7541f604479dc04279146a506e363ad85e.
This changelog entry describes source readiness and does not prove a published
Desktop installer or update feed.

## 0.9.21 — 2026-07-26

### Fixed

- Public Hub cards no longer claim more than the server said. The public-catalog
  mapper hardcoded `cloud-callable`, `callable: true`, `routingReady: true` and
  `Security scan A` for every row, so a package the server had marked
  unrunnable still rendered as callable with a passing scan. Delivery state,
  security grade, and invocation counts now come from the response and fail
  closed when absent; borrow volume is no longer reported as verified
  invocations, and an absent team member count stays unknown instead of
  defaulting to 1 and under-quoting credits.
- Local Workforce teams can be prepared again. Locally registered team bundles
  shipped without an execution graph, so preparation rejected them with
  `team_execution_graph_missing` while the surface reported a goal-binding
  problem instead. Team packages now project their own organization (entrypoint
  as manager, member directives as workers) and a rejected preparation returns
  its real issues rather than `preparedButUnbound`.
- Routing's semantic signal is actually semantic. The card router used a token
  hashing adapter that scored equivalent Korean and English requests at 0.0;
  it now uses the verified local sentence model, with hashing kept only as an
  explicitly degraded fallback.

### Added

- Project timeline snapshot: a project's chats, soul, and sitemap project into
  a redacted timeline surfaced on the project detail page and in chat.

This release binds Agentlas OS v1.1.66 at e76d8cd729c8c7f4a7d69be02c9e2c82ff5a97c5.

This changelog entry describes source readiness and does not prove a published
release, a signed installer, or a live automatic update.

## 0.9.20 — 2026-07-26

### Fixed

- Normal chat, Stormbreaker workers, and final synthesis now receive the same
  bounded, dependency-selected Context Slice after a task is concrete. A local
  Core fingerprint refresh keeps definitions and reverse references current;
  Desktop no longer reduces the AI sitemap to one file-count sentence or lets a
  Storm run bypass project structure.
- Context Map source and paths stay local. Desktop calls the installed Core
  through stdin with a bounded timeout, and Hub/Cloud discovery receives no
  project map payload. If the new Core is unavailable, a turn fails open and
  the existing Desktop memory path remains usable.

This release binds Agentlas OS v1.1.66 at e76d8cd729c8c7f4a7d69be02c9e2c82ff5a97c5.
This changelog entry describes source readiness and does not prove a published
Desktop release, installer, or update feed.

## 0.9.19 — 2026-07-26

### Fixed

- Agentlas no longer starts with no window when the display is asleep. The main
  window is created hidden and revealed on its first painted frame, but a
  machine that is asleep or locked at launch — a login item, the relaunch after
  an update, a lid closed mid-install — never paints that frame, so the reveal
  event never arrived and the app kept running with no window to click. Waking
  the screen afterwards did not help, because the one-shot event was already
  gone. The window is now revealed on first paint as before, again when the
  interface finishes loading, and finally after a bounded wait, so it always
  becomes reachable.

- Agents staffed for a goal now stay on it across later turns. Staffing a task
  force ran per turn, so the next message re-ran discovery and could return a
  different roster — or none — while the same goal was still open. Desktop now
  binds a durable goal, reuses the bound roster while its lease holds, and only
  releases it when the goal is explicitly completed.

This release binds Agentlas OS v1.1.65 at 89a1a770b46e19e77b291d6af78c884f827671ec.
This changelog entry describes source readiness and does not prove a published
Desktop release, installer, or update feed.

## 0.9.18 — 2026-07-26

### Fixed

- Updates no longer stall behind a false "some local Agentlas state could not be
  verified" recovery notice. After installing, Agentlas compared every protected
  database row against a snapshot taken before the install, so ordinary activity
  failed the check: on a real machine all ten violations were benign — nine were
  Hub bookmark sync timestamps written minutes after the snapshot, and one was a
  built-in agent prompt reseeded by the very release being installed. Row counts
  and the schema version matched exactly. The check now no longer runs after an
  install and can no longer hold one, and a recovery hold left by an earlier
  version is released on the next launch. No code path can raise that notice
  anymore — including a journal file that cannot be deleted, which is a disk
  problem rather than a continuity verdict and no longer keeps the hold alive.
  The preserved recovery copy is still written at install time and stays on
  disk, so restoring it by hand remains possible.

This release binds Agentlas OS v1.1.62 at 19b75025e5e252e90d93015a839c55d08fcb8061.
This changelog entry describes source readiness and does not prove a published
Desktop release, installer, or update feed.

## 0.9.17 — 2026-07-26

### Fixed

- Agentlas no longer leaves its private per-project state exposed to git. The
  sitemap, code map, project soul memory, memory log, curator decisions, skill
  trials, and the local credential index are outputs of features each user runs
  against their own files — they describe that machine's working tree and are
  never consumed by anyone else — so they are now added to the project
  .gitignore alongside the runtime databases that were already there. Projects
  provisioned before this release pick the entries up automatically without
  losing existing .gitignore content. A project that already committed one of
  these files keeps tracking it until its owner untracks it.

This release binds Agentlas OS v1.1.62 at 19b75025e5e252e90d93015a839c55d08fcb8061.
This changelog entry describes source readiness and does not prove a published
Desktop release, installer, or update feed.

## 0.9.16 — 2026-07-25

### Fixed

- The AI sitemap is refreshed on the run path again. The generator worked all
  along, but nothing outside ontology provisioning ever called it, so a project
  could sit on an empty skeleton — or a months-stale map — indefinitely while
  every turn quietly logged that the sitemap was missing or unreadable. The code
  map already repaired itself this way; the sitemap now does too, once per
  project per session and off the turn's critical path.
- A sitemap refresh no longer discards operator-maintained nodes. One map holds
  two kinds of node by design: the walker owns the file tree, while ui-route,
  interaction-surface, runtime-flow and release-gate nodes are maintained by
  hand under the same schema. Those carry no relative_path, so the annotation
  merge could not match them and a refresh replaced them with a directory
  listing. They are now carried through untouched and lead the map.

### Removed

- The Dashboard "project memory status" panel, along with its IPC surface. Its
  sitemap "Generate" button could never do anything — the handler returned a
  constant failure — and an auto-maintained sitemap should not need a button.

This release binds Agentlas OS v1.1.62 at 19b75025e5e252e90d93015a839c55d08fcb8061.
This changelog entry describes source readiness and does not prove a published
Desktop release, installer, or update feed.

## 0.9.15 — 2026-07-25

### Changed

- The connected model, not a keyword list, makes every judged decision: approval
  and risk classification, chat-vs-task intent, which agent to route to, which
  tools a task needs, task class, surface and design-style inference, and
  completion-claim gating. Wordlists are demoted to reference hints handed to the
  model — they no longer decide anything on their own, so a request in any
  language, dialect, or phrasing is judged by meaning.
- No more silent keyword fallback. When no connected model can reach a verdict,
  classification and routing return an explicit "undecided" and say a model is
  needed instead of guessing by keyword, and approval/risk/completion gates fail
  closed. A model that timed out or errored is distinguished from a genuinely
  missing model, so a transient hiccup isn't reported as "no model connected".
- The embedded Agentlas OS runtime's own resident judge (content-guard, pipeline
  stages, research loadout, privacy adjudication) now decides by meaning using
  this app's connected model through a universal host bridge — previously it was
  wired to nothing and silently fell back to keywords in every case. No model is
  hardcoded; provider, CLI, and local-model runtimes are all supported.

This release binds Agentlas OS v1.1.62 at 19b75025e5e252e90d93015a839c55d08fcb8061.
This changelog entry describes source readiness and does not prove a published
Desktop release, installer, or update feed.

## 0.9.14 — 2026-07-25

### Changed

- Publish auto-fix now converges to an uploadable package instead of dead-ending
  on a blocker. Publishing to the public Hub runs a generic remediation loop
  against the real gate: every blocking finding is handed to your connected model
  to fix in a throwaway copy — a real secret value is redacted to a placeholder,
  a documentation example that merely looks like a key is neutralised, a
  remote-shell installer is defanged — escalating to deterministic secret
  redaction and, only as a last resort, excluding a file, until zero blockers
  remain. A missing routing card is auto-generated from the agent's own identity.
  The result summary lists exactly what was auto-fixed. Your original folder is
  never modified; a real secret is never published — it is redacted, not shipped.
  This closes the case where a keyword scanner blocked publish on a placeholder
  like `sk-ant-...` inside a reference document with no way to proceed.

This release binds Agentlas OS v1.1.60 at 2430d2806782576177002a96f5e792e0439962e5.
This changelog entry describes source readiness and does not prove a published
Desktop release, installer, or update feed.

## 0.9.13 — 2026-07-25

### Added

- Publish auto-fix. Publishing an agent to the public Hub now runs a cleanup
  pass first, so a locally-built agent publishes cleanly without hand-editing
  files: virtualenvs, caches, and build artifacts are excluded; secret files
  (`.env`, private keys) are dropped while their `.example`/`.sample` siblings
  are kept; symlinks are stripped; and missing bilingual listing metadata is
  translated by your connected model, grounded in the agent's real name,
  tagline, and definition so the listing stays faithful rather than generic. A
  deterministic safety backstop still catches never-publish files and inline
  secrets even when no model is connected — and a real secret embedded inside a
  kept file blocks the publish rather than being silently shipped.

### Changed

- Security and language judgment moved from keyword lists to a resident LLM
  judgment service; the wordlists are now hints, not verdicts, and the judged
  verdict decides even for synchronous callers. This removes the false
  positives where declarative Korean security copy, ordinary words (for example
  "eyeliner" or "one surface"), or a money/destruction phrase with a qualifier
  ("without deleting…") were mis-flagged. Language detection now uses
  dominant-script analysis instead of flipping on a single Hangul character.
- An unrecognized scan severity is now treated as unsafe rather than "safe".
- Org-node team members preserve their real agent binding during member-cell
  materialization.

This release binds Agentlas OS v1.1.60 at 2430d2806782576177002a96f5e792e0439962e5.
This changelog entry describes source readiness and does not prove a published
Desktop release, installer, or update feed.

## 0.9.12 — 2026-07-25

### Changed

- Borrowed agents now keep an owner-scoped memory nest. Genuinely portable
  skills a borrowed agent learns (for example a retry-with-backoff habit) carry
  between your projects, while project-identifying details stay quarantined to
  the project they came from — a borrowed agent never leaks one project's
  specifics into another.
- Schema upgrade to v78, extending the team-member and borrowed-agent memory
  partitioning introduced in v0.9.11. The upgrade is additive and idempotent;
  existing memory is preserved in place.

This release binds Agentlas OS v1.1.58 at 47e2368e5c775d6345118c6409850872ec647738.
This changelog entry describes source readiness and does not prove a published
Desktop release, installer, or update feed.

## 0.9.11 — 2026-07-24

### Added

- Memory architecture rework. Team members are now first-class memory/experience
  owners: on upgrade (schema v75), every local team's org-chart members become
  first-class agents (id preserved from their slug, so existing member memory
  links automatically). Experience and chips can now accrue per member, not only
  to the team orchestrator. Existing orchestrator experience is not moved.
- Import existing memory: an "Import existing memory" action in the agent/team
  detail (My Agents) and an `agentlas memory import <path>` terminal command turn
  legacy markdown notes into Agentlas memory (embedded, idempotent, secret-redacted).
- Self-evolution now fires on normal runs (repeated failure, accumulated
  experience, repeated steering), not only scheduled-automation recovery.
  Trust-tiered: low-risk proposals auto-apply with an undo entry; high-risk
  proposals ask for approval — surfaced on the Dashboard, One, and the terminal
  (`agentlas evolve`).
- Memory relation graph densifies with deterministic `similar_to` edges on every
  memory insert path.
- Project memory status: the Dashboard shows whether PM soul, code map, and
  sitemap are present and were recently used, with a generate action when missing;
  content-free source-usage markers make "did this run use the code map?"
  answerable.

### Runtime

- This release binds Agentlas OS v1.1.58, pinned at
  `47e2368e5c775d6345118c6409850872ec647738`. This source note does not prove a
  Desktop Git tag, public installer, GitHub release, or update feed.

## 0.9.10 — 2026-07-24

### Changed

- Dashboard LLM connections/usage is now a responsive grid of provider cards
  grouped into collapsible sections (Subscription/CLI, API key, Local). Each
  card keeps its logo, shows a connected chip, two-line status, usage bars, and
  a bottom action row — the number of cards per row adapts to width.
- Hub agent cards dropped the meaningless first-letter identity tile; cards are
  text- and button-focused.

### Fixed

- Experience intake no longer throws a FOREIGN KEY constraint when a memory's
  owner is a team org-chart member (bound by slug, with no installed_agents
  row); it now skips accrual for non-installed owners instead of aborting the
  caller's curation.

### Runtime

- This release binds Agentlas OS v1.1.58, pinned at
  `47e2368e5c775d6345118c6409850872ec647738`. This source note does not prove a
  Desktop Git tag, public installer, GitHub release, or update feed.

## 0.9.9 — 2026-07-24

### Fixed

- Experience map: the map failed to load for every agent because the graph
  snapshot query referenced a `taste_draft_candidates.statement` column that
  does not exist, throwing a SqliteError. The map now renders its clustered
  nodes for all agents.
- Agent library: the roster (left) and detail (right) panes now scroll
  independently instead of scrolling the whole page as one unit.
- My Agents now surfaces bookmarked and recently-borrowed Hub agents and teams
  that are not yet installed, in a "Hub bookmarks · recently used" shelf
  (previously only agents borrowed 5+ times appeared).
- LLM connections/usage: provider status text (connected · usage · version)
  clamps to two lines instead of breaking the card; connect actions moved below
  the name row; a connected provider shows a green connected chip.

### Runtime

- This release binds Agentlas OS v1.1.58, pinned at
  `47e2368e5c775d6345118c6409850872ec647738`. This source note does not prove a
  Desktop Git tag, public installer, GitHub release, or update feed.

## 0.9.8 — 2026-07-24

### Experience

- Experience intake now redacts privacy spans (local paths, URLs, emails,
  phone-like numbers, opaque IDs) and admits the memory instead of discarding
  it. Hard blocks remain for secrets and confidential material, and a
  post-redaction rescan fails closed. Receipts record redaction counts, and
  skip/block reasons are visible in the new profile-card diagnostics.
- Long-number privacy detection no longer misfires on git SHAs, UUIDs, or
  timestamps.
- Successful interactive runs with a durable run receipt now auto-promote
  their experience candidates (previously only scheduled-automation
  recoveries promoted).
- Builtin agents accrue local experience via stable base fingerprints; exact
  Hub bindings are required only for public upload and marketplace listing.
- Owner-reviewed public unseal for operational experience chips (explicit
  consent + clean privacy scan + verification receipt) — public chips can now
  actually be created.
- Schema v74: per-agent usage ledger (first/last use, use counts, backfilled
  from run history), local agent bookmarks, and intake diagnostics IPC.

### Experience Map

- The 3D map now clusters by task type with deterministic assignment, cluster
  hulls, and human-readable cluster labels. Zoom-dependent label density,
  neighborhood highlight, cluster fly-to, and session-stable coordinates via
  a layout cache. Local nodes show real titles; Hub-sourced nodes keep safe
  labels, and nothing from the map is exported. The unmounted legacy 2D graph
  view was removed, and the map is front-and-center in both the agent and
  firm Experience tabs.

### Terminology & UX

- One concept, one name: Experience / Experience Chip / Equip. The
  "온톨로지 칩" tab is now "경험" (Experience); internal jargon no longer
  appears in user-facing copy (contract-tested).
- New Experience profile card: accrual funnel, recent experiences, equipped
  chips, and "why nothing accrued" diagnostics.
- Library roster: bookmark and frequently-used sections, per-agent usage
  badges, and team member usage rollups.

### One

- Work/One surface separation (schema v73): One only sees conversations it
  started; Work items no longer leak into the One home.
- One home now presents actionable use-case chips (build an agent,
  find/manage agents, create an automation, review experience) with a
  deterministic resume/rotation slot; chips deep-link into real capabilities.
- One persona directive in oneMode runs, and in-One direct automation
  creation with explicit success/error surfaces.

### Runtime

- This release binds Agentlas OS v1.1.58, pinned at
  `47e2368e5c775d6345118c6409850872ec647738`. This source note does not prove a
  Desktop Git tag, public installer, GitHub release, or update feed.

## 0.9.7 — 2026-07-23

### Added

- Runtime API-key elicitation: when an interactive chat run's matched tool is
  blocked on a missing credential, a bottom sheet now asks for the key in-app
  (password inputs with catalog labels and a setup link). Saving stores the
  value in the existing Keychain env vault and the run reconnects the tool
  immediately; declining or timing out proceeds without it plus an honest
  instruction to substitute an available alternative. Automations, agent
  apps, site studio, Telegram, and mobile runs never pause on this gate.
  The event and IPC carry key names and an outcome only — secret values
  travel exclusively through the pre-existing vault channel.

### Runtime

- This release binds Agentlas OS v1.1.58, pinned at
  `47e2368e5c775d6345118c6409850872ec647738`. This source note does not prove a
  Desktop Git tag, public installer, GitHub release, or update feed.

## 0.9.6 — 2026-07-23

### Fixed

- Restored the autonomous automation recovery/evolution pipeline that 0.9.5
  removed outright, closing the two gaps 0.9.5 named instead of deleting the
  feature: failure text is redacted (API keys, tokens, passwords, bearer
  headers, private-key blocks, and full URLs reduced to host-only) before it
  can reach a model prompt, agent memory, or an Experience record, and the
  Hub plug-in bridge only ever registers connection metadata — it never
  reads or writes a credential value, so remote MCP connections still need a
  person to enter the key in MCP settings before the vault is populated.
- A failed automation still forbids repeating the same approach after two
  consecutive failures, demands an auditable "Strategy change" declaration,
  and reports BLOCKED honestly when every alternative is exhausted — approved
  as auto-apply + notify + one-click rollback, unchanged from what shipped
  before 0.9.5's revert.

### Runtime

- This release binds Agentlas OS v1.1.58, pinned at
  `47e2368e5c775d6345118c6409850872ec647738`. This source note does not prove a
  Desktop Git tag, public installer, GitHub release, or update feed.

## 0.9.5 — 2026-07-23

### Security

- Hub plug-in discovery is advisory only. A Hub listing cannot fetch a manifest,
  register or enable an MCP server, or attach Keychain values to a remote
  request. Remote MCP connections remain an explicit Settings action.
- Automation retries can require a changed approach after repeated failures,
  but pass only the failure count to the next run. Failure bodies are not
  copied into model prompts, agent prompts, memories, or Experience records,
  and no recovery path can autonomously mutate an agent prompt.

### Runtime

- This release binds Agentlas OS v1.1.58, pinned at
  `47e2368e5c775d6345118c6409850872ec647738`. This source note does not prove a
  Desktop Git tag, public installer, GitHub release, or update feed.

## 0.9.4 — 2026-07-23

### Fixed

- Official macOS installs now repair only unsigned generated Python bytecode,
  re-verify the exact Developer ID requirement and Gatekeeper assessment, and
  seal the embedded Hephaestus and Python runtime trees read-only before any
  Python process can start. Clean installs take the same idempotent seal path;
  any unrelated signature or containment failure stops startup instead of
  weakening trust.
- The updater ZIP remains owner-writable for Squirrel's quarantine handoff,
  while the installed copy becomes immutable on first launch. Native ShipIt
  replacement is verified from a sealed old app to a writable new candidate.
- A background update relaunch now restores the existing encrypted account via
  Electron's asynchronous safeStorage path. Only temporary Keychain startup
  delay is retried without a recovery card; missing, expired, or invalid auth
  and every database, agent, and route violation remain fail-closed.
- Deferred account recovery now resynchronizes the mounted account and Hub
  state in the same process. Mobile Bridge waits during temporary auth recovery
  and no longer deletes paired-device credentials because Keychain was briefly
  unavailable.
- Opening Dashboard no longer performs a real connection probe for on-demand
  browser MCPs. On Windows this had launched a detached Chrome or Edge window
  at `about:blank` on every Dashboard visit; browser sessions now start only
  for an explicit browser test or a real browser task.

### Runtime

- This release binds Agentlas OS v1.1.58, pinned at
  `47e2368e5c775d6345118c6409850872ec647738`. This source note does not prove a
  Desktop Git tag, public installer, GitHub release, or update feed.

## 0.9.3 — 2026-07-23

### Fixed

- macOS automatic updates once again install through Squirrel. The final update
  ZIP keeps both `Hephaestus` and `python-runtime` owner-writable while ShipIt
  clears quarantine, without granting group or other users write access.
  Embedded Python still forces bytecode caches outside signed Resources, so
  installability no longer weakens the existing cache boundary.
- The release packager now rejects a macOS updater ZIP whose runtime entries
  cannot accept and remove extended attributes. It also verifies the exact
  signed ZIP bytes, protected Python cache routing, and code-signing requirement
  after packaging, preventing the read-only archive regression from returning.
- Existing v0.8.65/v0.8.66 installations can recover without downloading a
  replacement installer. Agentlas OS v1.1.57 quarantines only the exact stale
  ShipIt payload tied to the known `app.asar/dist` cleanup failure; the existing
  app and local Agentlas data remain in place so, once this corrected Desktop
  release is present on the feed, Retry or the next restart can resume the
  signed update channel.

### Runtime

- This release binds Agentlas OS v1.1.57, pinned at
  `db4b8a2a788f885b51962c5274bf625da2526ff9`. This source note does not prove a
  Desktop Git tag, public installer, GitHub release, or update feed.

## 0.9.2 — 2026-07-22

### Fixed

- Release metadata now keeps the public README, package version, and Linux
  package maintainer contract aligned without restoring private developer
  metadata to the packaged application.

### Runtime

- This release binds Agentlas OS v1.1.56, pinned at
  `3061292495b08d513dd5fcf2025a96d85813b627`. This source note does not prove a
  Desktop Git tag, public installer, GitHub release, or update feed.

## 0.9.1 — 2026-07-22

### Fixed

- Linux `.deb` packaging now uses the public Agentlas support contact instead of
  depending on private developer metadata in the packaged application manifest.

## 0.9.0 — 2026-07-22

### Changed

- Work and One task runs now start with full local execution permission so an
  agent can complete the requested shell and browser work without inventing a
  second approval boundary. The mobile-facing permission normalizer remains
  fail-closed, and read-only conversations keep tools disabled.
- Write/full runs now carry an explicit completion contract: investigate the
  cause, apply the fix, verify the result, and then report it. When execution is
  genuinely impossible, the runtime must name the exact missing permission,
  folder, tool, or connection and give the concrete next step.
- Ordinary browser navigation, clicking, typing, and reading can proceed without
  a hidden approval sheet. Payments, unsafe browser code, and an explicitly
  stored per-site denial still require or enforce the existing user boundary.

### Fixed

- macOS updater recovery no longer walks into Electron's virtual `app.asar`
  filesystem while removing a stale ShipIt payload. A failed native handoff can
  now clear the old payload and resume the signed update channel instead of
  pausing indefinitely with `legacy-cleanup-failed`.
- Codex write-mode and resumed write-mode runs now enable workspace-sandbox
  network access, allowing automations and acting chats to reach the dedicated
  loopback browser/CDP port and HTTP services while preserving the filesystem
  sandbox. Full mode remains the explicit sandbox bypass.
- A ready dedicated browser port no longer hard-fails only because its listener
  ownership cannot be re-verified; the launcher records a warning and continues.
- Dedicated automation and login Chrome processes disable background component
  updates and renderer/timer throttling so a long-running browser is not replaced,
  suspended, or killed underneath an active agent.
- The floating browser/computer-use panel retains its last good image through a
  transient capture failure instead of flickering back to an empty waiting state.
- Automation attention messages no longer expose internal reason codes such as
  `ambiguous_side_effect` or `partial_reconciliation_required`. Users receive
  plain completion, connection, input, retry, or safety-pause guidance while the
  raw reason remains internal to scheduling logic.

### Included

- Includes v0.8.66's restored light One interface and visible Work / One switch,
  seven exact integer-scaled poses from the supplied orange pixel-dog sheet,
  bundled pinned Playwright MCP runtime, and atomic pause for ambiguous external
  actions.

### Runtime

- This release binds Agentlas OS v1.1.56, pinned at
  `3061292495b08d513dd5fcf2025a96d85813b627`. This source note does not prove a
  Desktop Git tag, public installer, GitHub release, or update feed.

## 0.8.66 — 2026-07-22

### Fixed

- Restored Agentlas One's original light background and high-contrast card,
  menu, onboarding, and result surfaces after a dark palette made the product
  logo and navigation difficult to see.
- The One desktop sidebar now starts expanded, keeping the Agentlas One / Work
  product switch visible at the top left. Narrow windows retain the existing
  hamburger-controlled sidebar.
- Replaced the generated mint and orange mascot artwork with seven exact
  pixel-art dog poses cut from the supplied source sheet. The onboarding now
  uses those original pixels at integer scale and removes the generated
  firewall composite.
- Agentlas Browser now ships its exact Playwright MCP host inside Desktop and
  starts it with the signed app runtime. Clean installs no longer depend on a
  system Node/npm installation or an `npx` download, and the first-run browser
  readiness window now allows Chrome/CDP startup to complete.
- An ambiguous browser or external-action occurrence now clears its next due
  slot in the same database transaction that records the failed run. The
  automation stays enabled for explicit reconciliation without repeating the
  uncertain action every 15 minutes.

### Runtime

- This release binds Agentlas OS v1.1.56, pinned at
  `3061292495b08d513dd5fcf2025a96d85813b627`. This source note does not prove a
  Desktop Git tag, public installer, GitHub release, or update feed.

## 0.8.65 — 2026-07-22

### Security

- Pinned `sharp` to `>=0.35.0` (libvips CVE-2026-33327/33328/35590/35591) and
  `fast-uri` to `>=3.1.4` (GHSA-v2hh-gcrm-f6hx) via `overrides`, without changing
  the pinned Next.js major. This clears the high-severity `npm audit` advisories
  that were failing the release security preflight. Three moderate advisories
  remain and do not gate the release.

### Included

- Carries the previously unreleased v0.8.62 customer-safe One surface, v0.8.63
  on-device semantic agent routing, and v0.8.64 automation retry fix.

### Runtime

- This release binds Agentlas OS v1.1.56, pinned at
  `3061292495b08d513dd5fcf2025a96d85813b627`. This source note does not prove a
  Desktop Git tag, public installer, GitHub release, or update feed.

## 0.8.64 — 2026-07-22

### Fixed

- A scheduled automation that failed before any external tool ran (e.g. a
  transient LLM error) was misclassified as an ambiguous side effect and silently
  suspended — its `next_run_at` was cleared instead of retrying. A failure with no
  observed tool receipt and no prepared action never reached an external side
  effect, so `electron/workflow/run-graph.ts` now treats it as replay-safe and it
  retries on the next slot. This also unblocks the desktop release gate, which the
  regression had been failing.
- A scheduled run now records its run through the injected fire time
  (`electron/automation-scheduler.ts`), so `last_run_at` and the schedule advance
  share one clock and `next_run_at` never lands before `last_run_at`.

### Included

- Carries the previously unreleased v0.8.62 customer-safe One surface and v0.8.63
  on-device semantic agent routing work.

### Runtime

- This release binds Agentlas OS v1.1.56, pinned at
  `3061292495b08d513dd5fcf2025a96d85813b627`. This source note does not prove a
  Desktop Git tag, public installer, GitHub release, or update feed.

## 0.8.63 — 2026-07-21

### Fixed

- One's local specialist routing (`electron/agents/auto-router.ts`) no longer
  mis-routes on incidental keyword overlap — the cause of a café restock note
  being pulled into a "Meme Shorts Studio" team run. `selectAutoRoutedAgent` now
  applies the verified on-device multilingual model (potion-multilingual-128M) as
  a precision veto: a lexically-matched candidate is recruited only if the local
  model is semantically confident it fits the request; otherwise One stays solo.

### Changed

- Local agent routing gains the same semantic-vs-incidental discrimination the
  Hub/Cloud ontology provides, computed fully on-device (no prompt leaves the
  machine). Explicitly named agents, curated route hints, and machines without
  the embedding asset keep their existing behavior. `scoreAgent` now reports a
  `highPrecision` signal so explicit intent overrides the semantic gate.

### Tests

- New `verify-agent-route-semantic-gate` injects a deterministic semantic verdict
  to prove the café mis-route is vetoed, an eligible specialist still routes, an
  explicitly named agent overrides the veto, and machines without the model fall
  back to the legacy lexical path.

### Runtime

- This release binds Agentlas OS v1.1.56, pinned at
  `3061292495b08d513dd5fcf2025a96d85813b627`. This source note does not prove a
  Desktop Git tag, public installer, GitHub release, or update feed.

## 0.8.62 — 2026-07-21

### Fixed

- One now renders every progress, result, and error surface through a single
  shared customer-safe boundary (`shared/one-customer-safe.ts`). Internal
  runtime, CLI, borrowed-agent, session, and result-schema vocabulary — for
  example `Calling Codex CLI...`, a cross-domain studio name, `runtime-session`,
  or "structured result / exactly one safe One Surface" — is stripped before it
  can reach a customer. Progress shows the calm five-stage label and a specialist
  count instead of internal agent names.
- Result and error copy that previously exposed developer-schema terms (disabled
  "workbench", "structured result", "safe One Surface") in
  `electron/mcp/client.ts`, `electron/mcp/borrowed-task-force.ts`, and
  `electron/invocation/service.ts` now reads as plain, honest retry copy. A run
  that could not finish or validate a result says so instead of claiming success.

### Changed

- The task-force synthesis answer is pinned to the run locale, so an English run
  never ends in Korean product copy regardless of a borrowed agent's default
  language.

### Tests

- New `verify-one-customer-safe-copy` regression combines a behavioral test of
  the customer-safe boundary against the exact leaks captured in the official v2
  beta cut with a source guard over the One display paths. The One suite is
  realigned to assert the new customer-safe copy.

### Runtime

- This release binds Agentlas OS v1.1.56, pinned at
  `3061292495b08d513dd5fcf2025a96d85813b627`. This source note does not prove a
  Desktop Git tag, public installer, GitHub release, or update feed.

## 0.8.61 — 2026-07-21

### Changed

- One onboarding now uses only charcoal and mint surfaces, a clearly dog-shaped
  flat 2D mascot, and a flat local-device illustration. Paper, cream, red, and pseudo-3D Pac-Man
  styling are excluded from the One tutorial.
- Subscription, provider, starter-team, concept, and first-request selections
  are saved with serialized compare-and-swap writes. The AI brain connection
  action now waits for the latest saved provider state instead of racing a
  pending selection write.
- Provider membership links use the providers' official pricing or membership
  pages, and starter-team provisioning receives the active Korean or English
  locale.

### Fixed

- The tutorial can be closed immediately with its close control or Escape,
  including while provider detection is still running. Dismissal persists and
  reset clears every onboarding choice before starting again.
- macOS updater recovery repairs the narrowly scoped generated Python cache
  mutation inside the signed app, re-verifies the exact official identity
  `Developer ID Application: Jeongmin Kim (F469CGM7T5)`, Team ID
  `F469CGM7T5`, and bundle ID `com.agentlas.desktop`, then continues the normal
  automatic update. It never sends the user to a website to redownload or
  reinstall the app.
- Agentlas OS v1.1.56 provides the digest-verified in-app recovery bridge for
  affected installed Desktop v0.8.58 and v0.8.59 clients and retries that bridge
  even when the OS runtime is already current. Runtime update caches may take
  up to 24 hours to refresh; no installer download is required.

Agentlas OS v1.1.56 is pinned at
`3061292495b08d513dd5fcf2025a96d85813b627`. Source readiness does not prove
that a public Desktop Git tag, installer, GitHub release, or update feed exists.

## 0.8.60 — 2026-07-21

### Added

- One onboarding can now be closed at any step without losing the current
  scene, subscription choice, provider choice, starter-team selection, or
  first request. The Las helper reopens a dismissed guide from the exact saved
  point, while existing users keep the guide off until they opt in.
- Added an explicit path to explore One before an AI provider is fully ready,
  plus visible busy and connection-check states for every provider action.

### Changed

- One and its onboarding now use a charcoal-and-mint surface contract instead
  of paper, cream, or red presentation. Las is a flat 2D mint sprite, and the
  local-device explanation uses a matching flat illustration.
- Subscription and provider cards respond during tutorial replay as well as
  first run, so a migrated user can select a brain and advance instead of
  hitting a silent no-op.
- Agentlas OS v1.1.50 remains pinned at
  `5fc22464c1db33dabc0d4de2170053d1584b5682`. Source readiness does not prove
  that a public Desktop Git tag, installer, GitHub release, or update feed
  exists.

### Fixed

- macOS packages make the bundled Hephaestus and Python runtime resources
  read-only immediately after app signing and re-verify the pinned designated
  requirement before packaging. Python can no longer write `__pycache__` bytecode
  into `Agentlas.app` after installation and invalidate the signed bundle seal.
- Updater recovery now distinguishes a mutated source-app seal from a genuine
  Developer ID designated-requirement mismatch. The official `Developer ID
  Application: Jeongmin Kim (F469CGM7T5)` lineage remains unchanged.
- Closing, resuming, brain selection, brain connection, starter-team creation,
  concept review, and first-request entry were rechecked through the live
  Electron renderer and Main-process bridge.

## 0.8.59 — 2026-07-20

### Added

- Added a seven-scene One first-run tutorial with beginner, CLI-familiar, and
  expert paths, restart recovery, and a direct first-request handoff.
- Added a mint Las character treatment and a local-device/firewall illustration
  that explains the boundary between a web chat and work performed on the Mac.
- Added an exact pinned starter organization with frontend, backend,
  infrastructure, bug/security, and copy specialists.

### Changed

- AI-provider readiness and limited mode are now owned and revalidated by the
  Desktop main process instead of renderer state.
- Starter-team execution fails closed if a slug, package hash, provider, or
  saved group no longer matches the completed onboarding state.
- The exact onboarding starter releases are checked against the signed-in
  account and local library before execution. The tutorial does not claim an
  invented credit grant or route the user through GitHub payment.
- Keyboard focus, screen-reader status, contrast, localization, sound controls,
  and reduced-motion behavior now cover the complete tutorial flow.
- Agentlas OS v1.1.50 remains pinned at
  `5fc22464c1db33dabc0d4de2170053d1584b5682`. Source readiness does not prove
  that a public Desktop release or update-feed entry exists.

## 0.8.58 — 2026-07-20

### Added

- Agentlas One is now a first-class Desktop experience: one simple conversation
  can turn a request into a structured result while One quietly chooses,
  assembles, and coordinates the smallest useful agent team.
- One keeps approved preferences, reusable experience, measured improvements,
  project knowledge, task logs, and generated-result references in an organized
  local `~/.agentlas/one` workspace without exposing raw private transcripts.
- Proactive briefings surface useful risks, unfinished work, and ready results
  before the user has to know which agent, tool, or workflow to choose.
- Windows packages include a private pinned Node.js runtime so CLI providers can
  be installed from the Connect action even on a new PC without Node or npm.

### Changed

- One results adapt to the work: comparisons, plans, timelines, documents,
  files, media, and evidence render as compact, responsive interfaces instead
  of a developer-oriented event stream.
- The composer starts as a single line, grows naturally through ten lines, and
  then scrolls. System messages, failures, approvals, and follow-up guidance use
  the conversation language and everyday wording.
- One can suggest creating a reusable agent, keeping a recurring team, or
  preparing a privacy-safe Hub derivative only after real repeated use. Nothing
  is published, purchased, or sent outside the device without confirmation.
- Mobile-facing One projections are scoped to the selected paired Desktop so
  conversations and briefings from different computers never mix. This release
  publishes Desktop installers only; mobile store builds are unchanged.

### Fixed

- Hidden implementation details, raw provider errors, internal IDs, risk codes,
  and orchestration vocabulary no longer leak into beginner-facing One screens.
- Sidebar navigation keeps unfinished experimental agent apps out of the public
  surface and gives One a minimal full-width workspace.
- Agent Hub credit metadata no longer competes with agent titles for horizontal
  space.
- One keeps its automatic team policy while preserving the mobile read-boundary
  release check across saved agent-group routes.
- Replies to ordinary in-progress questions remain valid without requiring the
  Task-bound decision fields used only by One approval cards.

Agentlas OS v1.1.50 remains pinned at
5fc22464c1db33dabc0d4de2170053d1584b5682.
These source changes do not themselves publish a Git tag, installer, GitHub
release, or update feed.

## 0.8.55 — 2026-07-17

### Added

- A durable trigger outbox and graph reconciliation store preserve every
  scheduled occurrence, chain event, node checkpoint, and external-effect
  receipt across process restarts.
- Signed packages carry a pinned standalone CPython 3.12 runtime on macOS,
  Windows, and Linux. The release gate launches the packaged binary in an
  isolated environment and verifies the exact Workforce MCP inventory and
  protocol metadata before an installer can be published.

### Changed

- Hub Workforce preparation uses the exact Agentlas OS protocol, immutable
  source commit, complete tool schemas, source scope, account identity, and
  prepared-attempt receipt. Runtime or schema drift is a typed incompatibility,
  never a hidden local or alternate-source fallback.
- Automation outcomes distinguish completed, blocked, awaiting input, partial,
  refused, and failed states. A non-successful run remains enabled and visible;
  repeated errors no longer silently disable the schedule.

### Fixed

- A successful external action such as posting a comment is checkpointed before
  the next node starts. If a later Hub call, verification step, app shutdown, or
  network interruption fails, recovery skips the completed action and resumes
  from the durable receipt instead of posting it again.
- Trigger claims, stale-run recovery, and result commits use transactional
  compare-and-swap state so two schedulers cannot both replay one occurrence.
- Ambiguous external effects fail closed into a visible reconciliation state;
  users can inspect and resolve the exact occurrence without losing the
  automation or its selected session agent.

Agentlas OS v1.1.50 is pinned at
5fc22464c1db33dabc0d4de2170053d1584b5682. These source changes do not themselves publish a Git tag, installer, GitHub release, or update feed.

## 0.8.54 — 2026-07-17

### Changed

- LLM usage snapshots now include each installed CLI's detected and latest
  version. Claude Code, Codex, Gemini CLI, Antigravity, and Grok check their
  authoritative release source and update in the background only while the
  shared execution queue is completely idle. The post-update binary version
  must be re-detected before the update is reported as complete.

### Fixed

- Default `hub-allowed` automations, Site Studio, Telegram, TREX, and existing
  chat sessions no longer get replaced by a fresh global Workforce route.
  Only an explicit `hub-first` policy may pre-empt the selected target.
- CLI maintenance never interrupts an active or queued chat, automation, or
  Workforce run. Pinned unattended read automations also no longer switch to a
  different provider as a hidden fallback.
- Narrow Agent Hub cards move the credit badge below the identity block based
  on the card's own width, preventing long Korean or English names from being
  squeezed or pushed outside the card.
- Codex remains excluded from isolated Workforce leadership until its
  delegation authority can be removed by a measured runtime capability; error
  copy no longer hard-codes an already stale CLI version.

Agentlas OS v1.1.48 remains pinned at
98adf6d1bb0bdad5a919884c3916274d5a3e813f.
These source changes do not themselves publish a Git tag, installer, GitHub
release, or update feed.

## 0.8.53 — 2026-07-17

### Added

- Agent Hub is now a first-class destination in the main navigation, using a
  people-style job-market information architecture. Agents, Teams, and callable
  Hub plugins share one semantic search surface with real
  entity filters, availability state, and a reusable candidate pool.
- MiniMax, xAI, and OpenRouter join the API-provider set. Every BYOK provider
  now discovers model IDs from its live catalog and retains a manual model-ID
  path, so future model generations do not require a Desktop code change.

### Changed

- Session routing keeps the Agents already attached to the conversation. It
  recruits the minimum extra role from Agent Hub or Cloud only when the active
  model identifies a real capability or tool gap; it no longer runs a global
  candidate search for every message.
- The context chip reports the logical size of the history loaded on screen,
  not a fabricated percentage against a fixed 100,000-token denominator.
- Near-white canvas tokens and shared subtle elevation make recessed surfaces
  lighter while keeping the existing Agentlas design system.

### Fixed

- Composer menus, account and credit popovers, project and agent pickers,
  document menus, chat-row actions, file context menus, and the help menu now
  share one outside-pointer and Escape dismissal contract with keyboard focus
  restoration.
- Kimi and DeepSeek now use their OpenAI-compatible chat endpoints instead of
  being sent to obsolete Anthropic-compatible routes. Unknown model capability
  metadata stays unknown instead of being guessed from version-shaped names.

Agentlas OS v1.1.48 is pinned at
98adf6d1bb0bdad5a919884c3916274d5a3e813f. These source changes do not
themselves publish a Git tag, installer, update feed, or GitHub release.

## 0.8.52 — 2026-07-17

### Changed

- The hidden, currently unused Startup Founder Studio UI contract no longer
  blocks signed Desktop releases. Its feature-specific regression remains
  available to run independently while the release gate stays focused on
  shipped, user-visible Desktop surfaces and protocol compatibility.

### Fixed

- Mobile and unattended read-only runs now fall back visibly to an available
  BYOK or Ollama runtime when the Desktop's active CLI runtime lacks the verified
  restricted-read boundary. They still fail closed when no safe runtime is
  connected.

## 0.8.51 — 2026-07-17

### Fixed

- A new Startup Founder Studio idea now queues directly through the already
  authenticated local request bridge. A transient slow manifest response no
  longer tears down a healthy Studio server and loses the idea during a cold
  replacement startup.
- `New Idea` remains unavailable unless the Studio has a live bridge URL, and
  reuse health checks require repeated failure before restarting the server.

## 0.8.50 — 2026-07-17

### Added

- Dashboard Hub search now accepts a natural-language outcome and preserves the
  Hub semantic ranking across public descriptions, capabilities, trigger
  examples, lexical evidence, and embeddings. Recommendation cards show their
  rank and public fit context instead of pretending the agent name was the only
  search signal.

### Fixed

- Compact semantic search rows are enriched from the matching public catalog
  entry before identity deduplication. This removes the duplicate generic
  `Callable Hub agent` / install-only card that appeared beside the real Team or
  Agent card, while preserving legitimate Agent and Team namespaces that share
  a slug.
- Hub usage badges wrap within narrow cards, the Site prompt focus ring is no
  longer clipped by its rounded container, and the Site window header reserves
  the macOS traffic-light region at compact widths.
- The ambiguous `바이브코딩으로` action is now `Build에서 이어서 구현`, with
  an explicit tooltip explaining that the selected project folder receives the
  design revision before Desktop continues in Build.
- Startup Founder Studio now waits until its authenticated local request bridge
  is ready before enabling `New Idea`, preventing a cold-start submission from
  racing the launcher and disappearing before `requests.jsonl` is created.

## 0.8.49 — 2026-07-17

### Added

- A paired Agentlas Mobile client can now preview and privately save a
  registered local Agent or Team to Agent Cloud, preserve local-receipt recovery
  state, distinguish owner-private hard delete from Hub soft unpublish, and list,
  create, or numeric-revision CAS-update owner Cloud combinations from exact Hub
  release references. Cloud refusals retain retry/revision/partial-commit detail.
- A paired Mobile client may request one remote Hephaestus build, but the full
  runner cannot start until the local user approves a native Desktop warning for
  that exact run. Accepted starts are non-replayable, and interview output becomes
  structured `awaiting-input` / `resumable: false` rather than a false success.
  Build events continue to omit local paths, provider sessions, and raw results.

### Fixed

- Desktop now speaks the pinned Agentlas OS v1.1.48 Workforce federation
  contract end to end: every search declares the network scope, the signed
  federation result and source receipts remain intact, and selection plus
  execution are rejected if their lineage no longer matches. The model still
  chooses the team; deterministic code only preserves and verifies evidence.
- The reusable sitemap walker keeps a conservative 5,000-node default while
  Desktop explicitly requests its complete 25,000-node project budget. The
  resulting 13.2MB representative map remains below the dedicated 24MB read
  cap, so release compatibility no longer requires truncating the real map.
- Memory identity classification, background project-ontology ingest, empty
  layer warnings, and the multilingual 256-dimensional embedding fixes from
  0.8.48 are included in this release candidate.
- Firm-backed Teams resolve through their opaque local firm identity for Cloud
  upload, malformed Cloud-combination replies fail closed, and Mobile-triggered
  full-authority builds are single-flight per Desktop behind the local approval
  gate.

Agentlas OS v1.1.48 remains pinned at 98adf6d1bb0bdad5a919884c3916274d5a3e813f.
These sources do not themselves publish a Git tag, installer, or update feed.

## 0.8.48 — 2026-07-16

### Fixed

- Recall layers that were wired but silently accumulating nothing. A stated
  preference or identity fact now loads the schema block that instructs the
  model to file it as user_identity with high confidence (it was being demoted
  to a session note, leaving user_identity at 0 rows). A write-authority chat
  turn now kicks off a background folder-ontology ingest, so the ontology DB
  fills instead of staying empty across projects. The sitemap keeps its complete
  25,000-node default ceiling and injection reads through a dedicated 24MB cap,
  so a large repo's sitemap (13MB here) is injected rather than dropped by the
  2MB text cap. Each layer warns once when it injects nothing.
- Retrieval quality was measured on 468 real memories (79% Korean): Top-1 58.1%
  → 69.4% with the multilingual embedding, and cross-lingual recall went from
  -0.03 (worse than random) to reachable.

Agentlas OS v1.1.48 is pinned at 98adf6d1bb0bdad5a919884c3916274d5a3e813f.
These sources do not themselves publish a Git tag, installer, or update feed release.

## 0.8.47 — 2026-07-16

### Added

- Every completed, failed, or cancelled user turn now records exactly one
  compact Memory Ticket episode. A separate no-tools Curator may propose durable
  candidates, while deterministic privacy, permission, owner, and scope gates
  retain final authority.
- User-global, team, agent, and project memory share one chronological episode
  ledger without allowing one project's local memory into another. Project
  ontology now ingests bounded working-folder files, `.agentlas/ontology-inbox`,
  sitemap structure, and bounded `.agentlas/pm` material through one auditable
  lifecycle.
- Promoted, attested experience relations can influence pre-route agent choice
  only for the exact provider environment or its attested Agentlas Desktop host
  envelope, plus the exact project, content hash, and canonical relation. Graph
  centrality is never treated as query-independent authority.
- Browser now shows a live Agentlas Chrome frame and a read-only Mac screen
  preview with explicit permission state. Click and typing remain disabled until
  an Agentlas-owned signed native driver is available.
- Build mode now scaffolds and verifies the Agentlas OS package contract, then
  offers up to two blocker-targeted repair turns instead of accepting incomplete
  packages as routing-ready.

### Fixed

- Read-only turns keep their central receipt but do not materialize project
  files or durable memory. Firm and task-force planner/worker/synthesis turns
  receive distinct idempotent ticket identities, and global/project timeline
  recall requires the exact canonical project pair.
- Korean and cross-lingual memory recall uses the verified multilingual
  Model2Vec asset with calibrated lexical/vector fusion. The packaged runtime
  rejects missing, reordered, or hash-mismatched tensor parts.
- Browser approval capabilities are isolated per app instance, and the browser
  MCP host is pinned to the reviewed Playwright MCP release instead of resolving
  `latest` at every run. Agentlas no longer borrows another app's private
  Computer Use executable.

Agentlas OS v1.1.48 is pinned at
98adf6d1bb0bdad5a919884c3916274d5a3e813f.
These source changes do not themselves publish a Git tag, installer, update
feed, or GitHub release.

## 0.8.46 — 2026-07-16

### Fixed

- The Mobile pairing QR did not scan unless the camera was perfectly focused.
  The payload carried the full DER certificate — 796 of its 1228 characters —
  which forced a ~101x101 symbol into the pairing card at under half a
  millimetre per module, below what a slightly blurred camera resolves. The
  certificate proved nothing extra: the SHA-256 fingerprint is the complete pin,
  since Mobile hashes the certificate the TLS handshake presents and compares
  it. The payload is now 410 characters, the QR renders at error-correction
  level M rather than the level-L floor it was pinned to only to fit, and the
  bitmap and pairing card are larger. Mobile pins from the fingerprint alone
  with no trust anchor and still cross-checks a certificate when one is sent, so
  the trust model does not change. The certificate remains in the endpoint
  manifest, where the relay uses it as its CA. A contract test asserts the
  certificate cannot return to the QR and that the payload stays under the
  density ceiling; it fails when the certificate is restored.

Agentlas OS v1.1.45 is pinned at 49752a783e944c898ea023705104661b3beb87b2.
These sources do not themselves publish a Git tag, installer, or update feed
release.

## 0.8.45 — 2026-07-16

### Added

- **Structured Workforce decisions get one bounded same-model repair.** If the
  leader omits a required WorkOrder or Selection field, or the frozen-roster
  planner emits an invalid packet/allocation shape, Desktop returns a sanitized
  validation result, the exact schema, and a bounded/redacted prior answer
  marked as untrusted transient data to the same pinned model. A second invalid
  answer fails closed; persistent audit records retain digests and byte counts,
  never raw model output.
- **Hard gaps get at most two LLM-authored job-analysis refinements.** If a
  required slot has fewer eligible candidates than its authored cardinality,
  the same leader may replace the complete WorkOrder using only the previous
  validated redacted order and a candidate-free gap summary. One valid
  `requestExpansionForSlots` decision can use the remaining shared budget and
  re-search; repeated expansion, exhausted budget, or a final shortage fails
  closed before selection validation or execution.
- **Hub attempts and the authoritative chain are receipt-backed.** Exact
  request/response digests, retry decisions, superseded pre-refinement search,
  schema attempts, provisional-selection supersession, and the final immutable
  release chain remain observable through explicit durable transition records.
- **Prepared execution is cryptographically and operationally bound.** Desktop
  accepts only `agentlas.workforce-execution-plan.v5`, recomputes the Core v4
  runtime-bundle digest over the exact selected release, directive bundle,
  permission policy, and direct-agent or nested-team graph, and blocks a
  missing marker, legacy plan, unsupported group, or byte change before the
  planner or workers can start. A row is executable only when its top-level
  bundle contains a nonblank `systemPrompt`, `instructions`, or `agentMd`.
  The shared cross-language domain rejects numbers, non-ASCII object keys,
  recursive `__proto__`/`prototype`/`constructor` keys, lone Unicode surrogates,
  excessive depth, and excessive node counts instead of hashing ambiguous or
  prototype-sensitive JSON.
- **JIT tools are selected semantically and enforced per worker.** Desktop
  inventories only enabled, configuration-valid MCP servers allowed by the
  prepared policy, presents a private slot/release/runtime-scoped menu to the
  top host LLM, and requires exact capability coverage. It never sends that
  inventory to Hub and never reuses lexical auto-routing, wildcard grants, or
  execution history. Each runtime must return its own grant-enforcement proof;
  missing evidence fails closed.
- **Direct and nested execution share a Core v2 receipt.** Direct agents, team
  manager planning, declared graph workers, team synthesis, top synthesis, and
  the structural verifier receive unique invocation identities. Team manager
  plans get one same-model shape repair with no fallback, and the public receipt
  includes only the host-authored capability binding plan plus the private
  inventory digest.

### Changed

- **Leader outputs are direct, closed contracts.** WorkOrder and Selection use
  exact top-level and nested keys. Legacy leader-call envelopes—including the
  observed shape with `name` nested under `arguments`—are rejected as
  `work_order_invalid` or `selection_invalid`; Desktop never moves fields or
  turns model text into an MCP call.
- **Job-family constraints preserve recall without inventing an inverse
  taxonomy.** `requiredRoles` defaults empty, while title/task,
  `optionalCommunities`, and `optionalSkills` carry desired fit. Global and
  per-slot community exclusions are only explicit prohibitions or inherent
  incompatibilities. Exact same-ID positive/negative conflicts are rejected
  without host mutation or hardcoded ontology lineage.
- **Only ambiguous candidate search is replayable.** The read-only,
  deterministic selection-session replace/upsert may repeat the exact request
  once after a post-dispatch outer transport ambiguity. Pre-request setup
  failure, an explicit MCP protocol error, a received malformed tool payload,
  semantic validation failure, `validate_selection`, and `prepare_execution`
  are never retried.
- **Content-only input is closed at the Desktop trust boundary.** CandidateSet
  root, slot, candidate, semantic, operational, and evidence objects must match
  the pinned Core exact-key schema and ontology version. Candidate text is
  explicitly marked untrusted evidence rather than instructions, so injected
  ranking/history fields or agent-authored prompt commands never become valid
  selection inputs.
- **Frozen-roster allocations are exact model decisions.** `schema`, live
  runtime/model IDs, requirements, and at most eight reason codes are required;
  Desktop rejects rather than inserting defaults, trimming, or truncating the
  planner's allocation.
- **Local-model allocation now reflects executable host facts.** Ollama,
  LM Studio, and MLX advertise their detected model IDs with the runner's
  conservative 32k context, no unproved tools or image support, and exact
  `effort=none`. This removes the live Qwen dead end where model detection
  exposed a model but omitted the profile required by the strict planner. A
  duplicate Cursor inventory row was removed as part of the same live-runtime
  audit.
- **Codex 0.144.4 is fail-closed for untrusted and Workforce execution.** An
  actual harmless probe emitted a collaboration tool call even after
  `--disable multi_agent` and every other configurable tool feature was
  disabled. Desktop therefore blocks Codex Agent App, borrowed-package, and
  Workforce turns before CLI discovery or process spawn, excludes Codex from
  the Workforce planner inventory, and never emits the former false
  no-authority enforcement receipt. Ordinary explicitly trusted Codex use is
  unchanged.
- The bundled Core is Agentlas OS v1.1.45 at immutable commit
  49752a783e944c898ea023705104661b3beb87b2. Desktop now consumes Core's exact
  finite coverage-gap enum and shared accepted/rejected vectors, so live Hub
  exclusion classes cross the boundary while unknown or identity-bearing codes
  fail closed. The Workforce ontology remains
  `awo:2026-07-15.2`, raw JSON SHA-256
  `d6d30d45fe8d35fb785e165d1e80c6471a72436f0160c3933c21d4a31bf2fb32`.
- WorkOrder refinements now host-bind only the five already validated immutable
  transaction-envelope fields. The active LLM still authors every staffing,
  handoff, exclusion, and policy decision; envelope echo drift is recorded as
  `hostMutationApplied` plus the exact field-name list and immutable-envelope
  digest instead of consuming a semantic repair attempt.
- Strict Workforce planner prompts now show a parser-valid literal allocation
  from the live runtime inventory instead of pipe-delimited pseudo-values that
  the validator must reject. The model still authors every allocation and
  packet; Desktop never inserts a fallback packet. Benchmark failures retain
  bounded/redacted planner outputs, digests, partial selection artifacts, and
  blocked receipts so routing evidence remains scoreable.
- Independent assurance is encoded by the existing `reviews` relation. The
  leader is instructed to use it for verification/audit separation, and a
  selection that assigns the same immutable release to both ends fails repair
  instead of being deterministically reassigned.

### Verification

- Direct-object and legacy-envelope repair/exhaustion, two hard-gap WorkOrder
  refinements, selection expansion/repeat/exhaustion, shared Core/Desktop
  multilingual digest-v4 vectors and rejected-domain corpus, exact-request search replay and mutation
  no-retry boundaries, strict frozen-roster planning, 79 nested task-force
  checks, release foundation, fresh/stored/corrupt settings migration, top-turn
  auto-routing, TypeScript, production build, actionlint, and updater/release
  contracts pass locally.
- The opt-in live harness records a fixed reasoning benchmark without local
  project data. Terra/Codex proves the pre-spawn isolation block with zero Hub
  calls; Qwen proves same-model WorkOrder generation and authenticated
  `workforce.search_candidates` transport before any later contract gate.
- This source state does not prove a Desktop Git tag, installer, update feed, or
  GitHub release.

## 0.8.44 — 2026-07-16

### Fixed

- **Mobile read authority is now verified across every current execution route.**
  The release gate checks Workforce, exact temporary task forces, saved agent
  groups, Hub borrowed task forces, swarms, firms, and the direct runner as
  distinct source regions instead of relying on one stale occurrence count.
- v0.8.43 stopped in Linux OpenCrab preflight before packaging or public writes
  after the new Workforce route correctly added a seventh restricted-read
  boundary. The corrected contract and every command after that failure pass in
  the same Ubuntu 24.04 x64, Node 22, Electron/Xvfb environment.
- The bundled Core is Agentlas OS v1.1.39 at immutable commit
  cf71b8be1732f249b4d79d66246f7d3c0cd0790f. This source state does not prove a
  Git tag, installer, update feed, or GitHub release.

## 0.8.43 — 2026-07-16

### Fixed

- **Linux automation-store verification is now host-independent.** The test
  injects an exact Codex inventory before lazily loading the scheduler, so
  first-run runtime pinning cannot depend on a CLI installed on the runner.
- **The cached-parent deletion race reaches the real scheduler boundary.** Its
  `startGraphRun` interception is installed before the scheduler captures the
  export, proving a deleted automation creates no run, chat, or runtime side
  effect on slow Linux hosts as well as macOS.
- v0.8.41 stopped in Linux OpenCrab preflight before packaging or public writes.
  The failure was reproduced under Ubuntu 24.04 x64 with Node 22; the corrected
  failure point and all remaining Linux security commands passed there. The
  v0.8.42 Workforce source preparation is included in this release rather than
  being published separately.
- The bundled Core is Agentlas OS v1.1.39 at immutable commit
  cf71b8be1732f249b4d79d66246f7d3c0cd0790f. This source state does not prove a
  Git tag, installer, update feed, or GitHub release.

## 0.8.42 — 2026-07-16

### Added

- **Fresh installs now send ordinary complex first-turn requests through the
  host-LLM Agent Workforce Ontology path by default.** The top model writes the
  redacted work order, receives the Hub's hard-eligible immutable release menu,
  chooses the roster, and executes planner, distinct workers, synthesis, and a
  structural verifier. Explicit `/hep-network`, `/workforce`, and non-local Hub
  automations continue to enter the same path regardless of the dashboard toggle.
- **Selection and execution remain auditable.** Exact package/content hashes,
  handoffs, selection validation, execution receipts, and benchmark-only
  `agentlas.workforce.benchmark_selection_artifacts` are preserved end to end.

### Changed

- **Work-order hard constraints no longer erase useful legacy Hub profiles.**
  `required*` fields are reserved for non-negotiable catalog evidence. A broad
  required occupational community fixes the job boundary, clearly irrelevant
  communities such as travel are excluded, and title/task plus
  `optionalCommunities`/`optionalSkills` carry semantic fit for the host LLM.
  Controlled role IDs remain no-invention; an imprecise role is left empty.
- The pinned Core ontology is `awo:2026-07-15.2`, raw JSON SHA-256
  `d6d30d45fe8d35fb785e165d1e80c6471a72436f0160c3933c21d4a31bf2fb32`.
  Singular `payment` and general `security` now resolve to their canonical
  engineering communities.

### Safety and compatibility

- Existing stored `networkAuto:true` and `networkAuto:false` values remain
  authoritative. Only a new install or a valid older settings file with no
  Network field receives the ON default; a present corrupt or invalid file fails
  closed to OFF. Historical settings contain no per-field provenance, so this
  release does not rewrite ambiguous legacy `false` values.
- History, popularity, ratings, revenue, silent substitution, stale ontology
  versions, out-of-menu releases, and BYOM digest drift remain excluded or
  fail closed. The retired lexical route is explicit compatibility only.

### Verification

- Workforce selection/execution, 79 nested task-force checks, fresh/stored/corrupt
  settings migration, top-turn auto-routing, Dashboard opt-out UI, Core ontology
  snapshot, three-OS workflow, TypeScript, production build, and updater/release
  contracts pass locally.
- The bundled Core is Agentlas OS v1.1.39 at immutable commit
  cf71b8be1732f249b4d79d66246f7d3c0cd0790f. This source state does not prove
  a Git tag, installer, update feed, or GitHub release.

## 0.8.41 — 2026-07-15

### Fixed

- **Every test that means “current database schema” now reads the single package
  contract.** Twelve ontology, Experience, Memory, Taste, Firm, evolution, and
  bookmark tests no longer copy the old value 65. Historical fixture payloads
  remain 65 where the test intentionally proves upgrade compatibility.
- **Real-login browser failure isolation now matches the product's no-fallback
  rule.** A missing or failed Agentlas Browser is asserted as blocked; the test
  no longer dereferences a Playwright fallback that v0.8.38 deliberately removed.
- **Memory and local-route release tests now enforce the stronger current
  contracts.** Machine-specific agent memory without a bound project is proven
  session-only before Experience intake, and route reconciliation verifies its
  explicit `missing` count instead of comparing the obsolete result shape.
- v0.8.40 reached both macOS and Linux preflights but exposed those two stale
  contracts before packaging. The complete MCP resilience gate, current-schema
  suite, and both previously failing preflight paths now pass locally. No public
  package, feed, or production metadata was written for v0.8.40.
- Agentlas OS v1.1.37 remains pinned at immutable commit
  c86aa86ccb3424e67be0b45ec253cc408af99df7. This source does not prove a public
  installer; native updater, signing, and served-byte gates remain authoritative.

## 0.8.40 — 2026-07-15

### Fixed

- **Automation migration verification now follows the canonical package schema
  target instead of a stale literal.** The v64 permission replay still proves
  read/write authority preservation, and now also proves the v66 Hub package pin
  and v67 durable runtime pin columns while comparing `user_version` with
  `agentlasUpdateCompatibility.targetSchemaVersion`.
- v0.8.39 passed the corrected macOS scheduler guard but stopped in the Linux
  OpenCrab preflight because the migration fixture still asserted schema 65.
  No native packages, public release, feeds, or production metadata were
  written. The complete OpenCrab security command sequence now passes locally
  before the v0.8.40 tag.
- Agentlas OS v1.1.37 remains pinned at immutable commit
  c86aa86ccb3424e67be0b45ec253cc408af99df7. This source does not prove a public
  installer; native updater, signing, and served-byte gates remain authoritative.

## 0.8.39 — 2026-07-15

### Fixed

- **The release scheduler guard now declares the runtime pin required by the
  production contract.** Its invocation is intentionally mocked and has no host
  runtime inventory; the fixture now pins its test Codex runtime instead of
  accidentally testing the unrelated `pinned-runtime-unavailable` boundary.
- v0.8.38 stopped in macOS preflight before packaging because that stale fixture
  expected an unpinned automation to execute with no detectable runtime. No
  public release, update feed, signed artifact, or production API metadata was
  written. v0.8.39 carries the same product repair with the corrected gate.

### Verification

- Agentlas OS v1.1.37 remains pinned at immutable commit
  c86aa86ccb3424e67be0b45ec253cc408af99df7. This source does not prove a public
  installer; native updater, signing, and served-byte gates remain authoritative.

## 0.8.38 — 2026-07-15

### Fixed

- **Scheduled automations now preserve one durable execution identity.** The first
  run pins the exact runtime kind, backend, model, source, long-context setting,
  and effort on the automation row. Later global runtime changes cannot silently
  move a Codex automation to Claude or create a separate provider session.
- **CLI session recovery is fail-closed for unattended work.** Codex and Claude
  emit lifecycle receipts for resume, create, fingerprint change, resume failure,
  and session-store failure. A failed resume no longer clears the record and
  quietly starts a fresh CLI conversation during an automation run. Every run
  also receives a bounded durable capsule containing the prior outcomes.
- **The other-computer `EPERM` loop is classified correctly and its Korean
  workspace instruction is honored.** `작업 루트는 /Users/...` now binds the
  hidden automation chat to that cwd. `EPERM`, `Operation not permitted`, halted
  execution, missing input, and failed tool results cannot be recorded as a
  successful run, so the existing three-failure pause can stop a broken loop.
- **Real-login browser automations cannot drift into a fresh browser profile.**
  Explicit `Agentlas Browser`, CDP, or port 9222 intent outranks the generic
  Reddit/social Computer Use heuristic. Browser mode exposes only the Agentlas
  Browser host and removes the fresh Playwright-profile fallback.
- **Pinned Hub packages now reach the actual single-agent call.** A stored Hub
  `packageHash` is passed to `hepCall --version`; mixed pinned targets are
  resolved independently so one hash is never applied to another package.
- **Nested orchestration keeps the three-level Agentlas hierarchy executable.**
  The top host LLM may compose local, Cloud, and Hub units; packaged Teams retain
  their manager/worker graph; user-created Groups retain their generated
  middle-manager planner. Failed worker packets and conflicting file claims are
  surfaced instead of synthesized as a successful final answer.
- **Release promotion now updates the live Desktop API.** The sole release writer
  overlays immutable current verification tooling and, after stable promotion,
  applies the verified production env through Railway. A separate bounded
  recovery workflow repairs already-published metadata without rebuilding apps.

### Verification

- Automation store, runtime resume, typed result, real-login browser selection,
  borrowed Team/Agent fail-closed, swarm engine, curator nest, task-force memory,
  updater/release contract, and TypeScript gates pass locally.
- The bundled Core remains Agentlas OS v1.1.37 at immutable commit
  c86aa86ccb3424e67be0b45ec253cc408af99df7. Source verification does not prove
  a public installer; signed native updater gates and served bytes remain the
  release authority.

## 0.8.37 — 2026-07-15

### Fixed

- **Automatic routing now validates the exact orchestration target before it
  reaches the chat executor.** Local Agent, Team, and Group targets must carry
  their matching `agentId`, `firmId`, or `groupId`; Cloud and Hub Agent/Team
  targets must carry a non-empty slug. A malformed or stale IPC response can no
  longer crash the renderer while reading `entityKind`.

### Boundaries and edge cases

- v0.8.36 passed the Linux security preflight and produced a verified Windows
  artifact, but the stale macOS QA response omitted its required target and the
  atomic release barrier stopped promotion. No partial public release or feed
  update was written; v0.8.37 replaces that unpublished candidate without
  rewriting its immutable tag.
- The bundled Core remains Agentlas OS v1.1.37 at immutable commit
  c86aa86ccb3424e67be0b45ec253cc408af99df7.
- This source commit and Core pin combination does not prove a Git tag,
  installer, update feed, or GitHub release. Stable/latest remains blocked
  until every native package, install-lifecycle, and served-byte gate passes.

## 0.8.36 — 2026-07-15

### Fixed

- **The Linux release preflight now recognizes all six restricted-read
  propagation paths.** The new exact temporary-TF path carries the same
  main-owned mobile read boundary as Group, borrowed, swarm, Firm, and direct
  execution; the release contract now verifies that sixth path instead of
  rejecting the secure expansion as an unexpected count.
- **The bundled Core remains Agentlas OS v1.1.37 at immutable commit
  c86aa86ccb3424e67be0b45ec253cc408af99df7.** Its verified cross-platform
  Stormbreaker runtime and exact Agent/Team Hub-kind contract are unchanged.

### Boundaries and edge cases

- The source commit and Core pin combination does not prove a Git tag,
  installer, update feed, or GitHub release. All native and served-byte gates
  must pass before stable/latest promotion.
- v0.8.35 reached real CI jobs but its Linux security preflight rejected a
  stale five-path assertion before packaging. It was never promoted; v0.8.36
  supersedes it without mutating the immutable source tag.

## 0.8.35 — 2026-07-15

### Fixed

- **The signed release workflow is valid before any package job starts.** Job
  environment paths now use the workflow-safe workspace context, and the
  Windows/Linux updater identity shell check no longer contains escaped quotes
  that break Bash parsing. All three release workflow definitions pass
  `actionlint` before this source tag is created.
- **The bundled Core is Agentlas OS v1.1.37 at immutable commit
  c86aa86ccb3424e67be0b45ec253cc408af99df7.** Background Stormbreaker child
  runs preserve bounded replans even when a host supplies a reduced argument
  namespace, and promoted Hub stages retain their exact Agent/Team kind.

### Boundaries and edge cases

- The source commit and Core pin combination does not prove a Git tag,
  installer, update feed, or GitHub release. Stable promotion still requires
  every Windows, Linux, signed/notarized macOS, updater-lifecycle, and served
  asset byte gate to pass.
- v0.8.34 was source-tagged but its workflow definition failed before creating
  jobs, so it was never eligible for stable/latest promotion. v0.8.35 replaces
  that unpublished candidate rather than mutating its immutable tag.

## 0.8.34 — 2026-07-15

### Changed

- **Updater repair now begins with the running app's immutable macOS trust
  lineage.** Automatic update work refuses an app that does not satisfy the
  pinned Developer ID, bundle identity, designated requirement, notarization,
  and Gatekeeper checks. A local candidate has its own bundle ID, user-data
  namespace, Keychain service, and disabled update feed, so it cannot share an
  official install identity.
- **Public release promotion now has one writer and an all-platform byte
  barrier.** Windows/Linux package jobs emit only Actions artifacts. The signed
  macOS writer verifies every required artifact and feed locally, uploads the
  full set itself, downloads every staged public asset again, compares its
  bytes and source-bound macOS verification evidence, then and only then can
  set stable/latest. Windows/Linux feeds must also declare the exact generated
  SHA-512 and byte size for every auto-update artifact; a filename-only feed
  cannot pass the barrier.
- **Updater recovery UI is now a CI gate.** The production renderer explicitly
  tests the untrusted-install recovery action in Korean without changing the
  product's English default, and the shared preload mock models Mobile Bridge
  status instead of returning an undefined fallback that can hide UI defects.
- **The release embeds Agentlas OS v1.1.36 at one immutable commit.**
  Package metadata, updater contracts, release workflows, and the three-OS
  harness pin 0cb90fc354d065b9af6894d6570df3de82fb53f6. Exact
  `cloud|hub/agent|team/<slug>` references preserve both scope and entity kind,
  and a Team without a signed executable graph fails before model execution.
- **`/hep-storm` is an executable Desktop swarm boundary.** The chat route
  preserves the raw command, removes only the routing slug from the worker
  goal, binds the Desktop runtime inventory to model/effort allocation, and
  marks a packet failure as blocked rather than presenting synthesized text as
  a completed final gate. The Core harness and Desktop executor contract both
  run before Windows, Linux, and signed-macOS release packaging.
- **The top-level LLM now executes exact Agent, Team, and Group units without
  flattening them.** A temporary TF can mix Cloud, Hub, and Local targets.
  Local Groups run a generated group planner, distinct member turns, and group
  synthesis. Packaged Teams run their signed manager plan, separate worker
  turns, and manager synthesis before returning exactly one result to the
  parent TF. `/hep-network` enters this route-to-execution bridge directly.
- **Registered local Agents and Teams can be uploaded without finding their
  source folders again.** Agent Cloud resolves the selected local identity to
  its authoritative source path in the main process. My Agents manages a Team
  as one owned unit, keeps its orchestrator/member topology intact, and hides
  background eval/judge roles from the ordinary management surface.
- **Normal Desktop turns retain the mandatory, fully local Model2Vec hybrid.**
  No server embedding or per-user API cost is used. Retrieval ranks every
  eligible row before applying the adaptive all-relevant-or-top-k budget, and
  borrowed-agent semantic/governance relations survive projection rebuilds in
  per-agent SQLite nests.

### Boundaries and edge cases

- A local candidate, a source checkout, a package test pass, or a version bump
  cannot become an official macOS install through identity=null, an Apple
  Distribution signature, a QA environment variable, or a copied app bundle.
- The source commit and Core pin combination does not prove a Git tag,
  installer, update feed, or GitHub release. The official release is complete only after
  the reviewed `main` commit passes the native Windows/Linux install-update
  lifecycle, the signed/notarized macOS publication gate, and the served-byte
  update-feed verification.

## 0.8.33 — 2026-07-15

### Fixed

- **The auto-updater no longer quarantines healthy install journals after a
  release grows the protected-table list.** A continuity snapshot is written by
  the previous app version, so schemaVersion 2 validation now accepts the
  snapshot's own self-consistent protected-table set instead of requiring exact
  equality with the running build's `CONTINUITY_CORE_TABLES`. v0.8.32 grew that
  list from 31 to 32 tables, judged every inherited journal corrupt, exited once
  with "Update recovery required", and left automatic updates permanently
  paused behind a same-version corrupt-journal marker.
- **Continuity verification and recovery-copy checks iterate the snapshot's
  recorded tables.** Older journals verify exactly what their writer protected;
  freshly captured snapshots keep protecting the full current list.
  schemaVersion 1 journals keep their frozen historical table set, and
  inconsistent or empty protection maps still fail closed.

### Boundaries and edge cases

- Machines that already ran v0.8.32 hold a corrupt-journal marker stamped with
  that same version, so their updater does not check the feed again on its own.
  Removing `updater/install-journal-corrupt.v1.json` from the app's user-data
  directory and relaunching restores automatic updates without reinstalling.
- v0.8.33 was published as the stable/latest GitHub release after its complete
  Windows, Linux, and signed/notarized macOS asset set passed the release
  barrier. Source changes made after that tag are not part of v0.8.33.

## 0.8.32 — 2026-07-15

### Changed

- **Normal Desktop turns now recall governed context without a manual agent
  command.** `runMcpInvocation` passes the effective user task to owner-scoped
  Memory retrieval on every ordinary turn and automatically selects an eligible
  reviewed Experience overlay for the exact agent, package, project, and runtime
  environment. Restricted Agent App runs remain memory-free, and an exact
  Operational overlay takes precedence over the local Experience overlay.
- **Experience recall now uses a mandatory, fully local Model2Vec hybrid.**
  Desktop persists a 352-dimensional vector made from the verified
  `potion-base-8M` int8 semantic channel (256 dimensions) and deterministic hash
  channel (96 dimensions). It fuses vector and lexical evidence with RRF;
  Desktop uses bounded confidence/relation evidence while the Core nest reader
  keeps salience as a prior. No server embedding or per-user API cost is used.
- **Governed recall now ranks every eligible row before applying the token
  budget.** If all relevant memories fit they are loaded together; otherwise
  the vector/RRF top-k is selected. Privacy-unsafe source classes are rejected
  at curation/Experience capture; superseded, wrong-agent, wrong-project,
  wrong-package, and wrong-environment rows remain filtered before ranking.
- **Semantic and governance relations no longer share authority.**
  `similar_to` is derived from compatible local vectors within one Experience
  Pack. `supersedes` and `contradicts` require an explicit reviewed relation and
  are never inferred from similarity; a target with a valid promoted
  replacement is removed from retrieval before semantic ranking.
- **Borrowed-agent experience is projected into its per-agent SQLite nest.**
  Semantic `similar_to` links and reviewed `supersedes` / `contradicts` edges
  survive projection rebuilds without falling back to whole-file `cat` memory.
  Core queries the nest with its exact `hub:<slug>` identity and an adaptive
  all-relevant-or-top-k budget.
- **Packaged builds verify the model payload before signing or publication.**
  Both builder configurations run the same `afterPack` gate, which requires the
  pinned manifest, tokenizer, MIT license, int8 embeddings, scales, file sizes,
  and SHA-256 content identity to match the embedded Agentlas OS checkout.
- **Desktop now embeds Agentlas OS v1.1.31 at one immutable commit.** Package
  metadata, updater contracts, release workflows, and the three-OS harness pin
  `738b78f40b5efc9b2dd4cc66c94a3805e70c79f5`. The hotfix preserves verified
  Model2Vec bytes on Windows, installs the model during self-update, and repairs
  detected-host memory hooks.
- **The Linux release migration fixture now mirrors the complete v55
  relation-edge shape.** The v65 `similar_to` schema rebuild is therefore
  verified against the real legacy column contract rather than an invalid
  two-column stand-in.

### Boundaries and edge cases

- Embeddings remain local-only and in-process. Hash-96 is an explicit degraded
  fallback if the verified bundled model is absent or invalid, not the normal
  packaged quality path.
- A source checkout, local test pass, or package version does not prove that an
  installer is public. Windows/Linux first stage a prerelease; only the signed
  macOS publisher can verify the complete cross-platform asset set and promote
  it to stable/latest.
- This source version and Core pin do not themselves publish a Git tag,
  installer, update feed, or GitHub release.

## 0.8.30 — 2026-07-15

### Changed

- **Desktop now embeds Agentlas OS v1.1.29 at one immutable commit.** Package
  compatibility metadata, the updater contract, the three-OS Core harness, and
  both release workflows all pin
  `2d161b267c9516699d18d05afcc7ec05d2ba7f09`.
- **External host Builds now share the same post-build portability boundary as
  Desktop.** Claude Code, Codex, Gemini, and Antigravity ask whether to save the
  verified package owner-private in Agent Cloud or keep it only on this
  computer. No answer remains local-only, Cloud failure preserves the local
  result, and public Hub publication is never inferred.
- **Fresh Core interviews default consistently to English.** Korean remains an
  explicit locale and the synchronized host adapters use the same interview
  directive and scoring contract.

### Boundaries and edge cases

- Agent Cloud remains private package storage, not hosted model execution.
  Mobile can use a Cloud-restored package only through a Desktop that restored
  and installed it.
- Desktop v0.8.29 with its immutable Core v1.1.28 bundle remains a valid prior
  release; this patch updates new/offline packages to the current Core without
  rewriting existing local agents or ontology loadouts.

## 0.8.29 — 2026-07-15

### Fixed

- **Release UI checks now follow the language actually rendered by Desktop.**
  Team search, team selection, and hired-agent assertions cover both English
  and Korean instead of assuming a Korean first-run locale.
- **Mobile relay pairing metadata is covered by the release contract.** The
  authenticated exchange must return the advertised relay endpoint and secret
  without weakening the existing local pairing boundary.
- **The Build Cloud consent contract is now a required release gate.** Signed
  macOS and cross-platform packaging verify that Cloud upload remains explicit,
  private, single-flight, and safely local-only when dismissed.
- **The embedded runtime boundary remains Agentlas OS v1.1.28.** Canonical
  first-contact still completes before agent work starts, and workload routing
  still introduces no vendor model alias or guessed model table.

## 0.8.25 — 2026-07-15

### Added

- **A completed Build now asks one explicit portability question.** After the
  package passes security verification and is registered locally, Desktop asks
  `Cloud에 올리기` or `로컬에만 저장`. Private Cloud storage is never inferred,
  closing the dialog means local-only, repeated clicks cannot duplicate the
  upload, and public Hub publication remains a separate action. Another
  Desktop must restore and install the package before its paired Mobile can
  invoke it; Agent Cloud storage is not hosted model execution.
- **Agentlas Site can turn an owned agent, team, firm, or saved group into an
  isolated Agent App.** Astryx scaffolding, local preview, verified publishing,
  thumbnails, and local-project deletion now share one Main-owned contract.
  Deleting the local project never implies that a remote deployment was
  deleted; Desktop shows the retained deployment and requires acknowledgement.
- **Agent App creation now reviews system-wide MCPs before scaffolding.** The
  native review makes keyless/key-required state, readiness, and blocked
  declarations visible. Consent belongs to the exact app project and readiness
  snapshot; it is never inferred from an agent package or a stale card.
- **A minimal keyless System Time MCP proves the safe attachment path.** It is a
  Desktop-global MCP, not agent-owned state, and exposes only current-time and
  timezone-conversion tools. Its command, source digest, environment, tool set,
  generated config, and one-run binding are revalidated before dispatch.

### Fixed

- **Paired Mobile reconnects survive an ordinary Desktop restart.** Desktop
  reuses the last secure local endpoint when possible, falls back to a new port
  only when the retained port is already occupied, and can advertise the
  authenticated Cloud relay without weakening local TLS or pairing checks.
  Retry-safe RPC ordering, revocation, and snapshots remain Main-owned; raw
  streamed confirmation fences are no longer exposed as assistant text.
- **Fresh installs now default consistently to English.** Korean remains an
  explicit locale choice, while fallback labels across Build, Oberon, T-Rex,
  receipts, projects, and ownership no longer silently switch a Windows or
  Linux user back to Korean. Platform copy says `this computer` instead of
  naming the developer's Mac.
- **One broken MCP can no longer starve an Agent App.** Decline, missing keys,
  malformed legacy registry rows, connection/config/runtime failure, or
  readiness races remove the affected MCP and continue the app in stateless
  no-tool mode. Unpinned Brave Search remains visible as blocked and cannot
  receive a key or execute until installer provenance is cryptographically
  bound.
- **The built-in System Time MCP no longer executes a mutable file from the
  user profile.** Desktop launches a bounded gzip payload from exact audited
  argv, verifies its source digest before evaluation, and passes Agent Apps a
  compact canonical in-memory config. Legacy global rows migrate in place while
  preserving their id, enabled choice, install time, and bindings. Tampered
  command, payload, transport, URL, environment, wrapper, or config rows fail
  closed to the same no-tool path instead of opening a fallback transport.
- **Packaged Electron code now uses an explicit fuse contract.** Run-as-Node
  remains globally enabled for required workers, whose internal call sites
  exact-gate command and argv; the fuse itself is not path-scoped. Node option
  and inspector injection are disabled. The app entry is restricted to ASAR on
  all targets; Electron's embedded ASAR integrity validation additionally
  covers supported macOS and Windows packages. This does not change the
  existing signing boundary: macOS is signed and notarized; Windows and Linux
  artifacts remain unsigned.
  Moving every worker to a dedicated bundled Node or utility process is still
  required before Run-as-Node can be disabled completely.
- **MCP cards now reflect fresh Main-process state.** A check mark requires both
  durable consent and current readiness; blocked, changed, revoked, and offline
  states remain distinct. Launch respects an existing approval or decline and
  prompts again only after a relevant state change or explicit user review.
- **Active Desktop agents can read existing project memory without mutating it.**
  Canonical root and `.agentlas` identities are bound at activation, and stable
  descriptor reads reject symlinks, non-regular files, oversize inputs, and
  mid-read replacement. A project-identity failure drops only project memory;
  the agent's own global memory remains available. Site, Agent App, and Mobile
  restricted runs still receive no project memory.
- **Model allocation uses exact host evidence instead of guessed capacity.**
  Codex inventory parsing now binds per-model effective context, tool/image
  support, and supported reasoning levels; unsupported `max` requests clamp to
  the highest real level. Builder, task-force, firm, and swarm receipts are
  reconciled with the effort actually sent by Codex and contain no prompt,
  hidden rationale, path, account, or secret data.
- **Project Foundation promotion is fail-closed.** Agentlas OS v1.1.28
  first-contact must return the complete merge-only/privacy receipt before
  Desktop marks a folder active. This does not introduce a vendor model alias or
  deterministic model table. The fallback is limited to a genuinely
  absent Core/Python runtime; lock contention, partial receipts, and unsafe
  `.gitignore` state are not treated as success.

### Boundaries and edge cases

- Existing activated folders without the new filesystem identity stay safe but
  omit project-local memory until the next authorized writable contact or an
  explicit activation refreshes the binding.
- Agent App MCP execution is intentionally limited to the audited System Time
  server in this candidate. Other declarations remain visible but blocked.
- Internal plans, QA receipts, and private screenshots are now ignored; the
  public documentation allowlist remains tracked.
- A private Cloud save failure never rolls back the verified local package.
  Login, offline, security, quota, or revision errors remain visible and
  retryable; Desktop does not fall back to a public Hub upload.

## 0.8.24 — 2026-07-14

### Fixed

- **Desktop now embeds the same Agentlas OS v1.1.28 first-contact contract as
  Terminal and every plugin surface.** Codex, Claude Code, MCP, Network, owner
  Cloud, and Storm contacts synchronously install the Core-owned project soul,
  memory map, code map, ontology, Career Graph, and complete `.agentlas/`
  privacy block before agent work starts.
- **Existing project contracts remain merge-only.** Desktop never rewrites Git
  index state or removes intentionally tracked public `.agentlas` contracts;
  it reports those paths while keeping newly generated local memory ignored.
- **Workload allocation remains host-driven and non-deterministic.** No vendor
  model alias or tier-to-model mapping was added; the parent AI selects an exact
  live-advertised model ID and Desktop only validates the choice.

## 0.8.23 — 2026-07-14

### Fixed

- **The canonical first contact path now completes on Windows through
  Agentlas OS v1.1.27.** Windows ACLs no longer surface as false POSIX permission
  failures, so Desktop keeps the same Core-owned project soul, memory, code
  map, ontology, Career Graph, and privacy-first `.gitignore` contract on all
  three desktop operating systems.
- **The live-verified workload boundary still contains no vendor model aliases
  or tier-to-model mappings.** The parent AI supplies an exact advertised ID;
  Desktop validates inventory, capability, context, cost, and explicit pins.

## 0.8.22 — 2026-07-14

### Fixed

- **The release gate now verifies the new first contact contract instead of the
  retired visit threshold.** The first writable Desktop contact must create the
  canonical Agentlas OS v1.1.25 project architecture and privacy block
  immediately; later read-only turns must neither create a project nor record
  another writable visit.
- **The live-verified workload boundary remains enforced.** Parent AIs select
  exact model IDs from runtime inventory without vendor model aliases or
  tier-to-model mappings, while Desktop validates capabilities, context, cost,
  and explicit pins.

## 0.8.21 — 2026-07-14

### Added

- **Every writable folder gets the canonical Agentlas project architecture on
  first contact.** Desktop calls Agentlas OS v1.1.25 instead of maintaining a
  second initializer, so the project soul, memory map, code map, ontology,
  Career Graph, and privacy-first `.gitignore` are identical to Terminal,
  Claude Code, Codex, Network, Cloud, and Storm. Existing files remain
  merge-only and are never overwritten.

### Fixed

- **Workload allocation no longer embeds vendor model aliases or tier-to-model
  mappings.** The parent AI receives only live-verified model IDs and must pick
  an exact advertised ID. Desktop validates that choice and explicit pins,
  then preserves the active model when the choice is missing or stale.
- **Static picker catalogs are no longer treated as executable allocation
  inventory.** Claude Code and BYOK advertise only the active verified model;
  Codex, Grok, and Ollama expose models returned by their live discovery paths.

## 0.8.20 — 2026-07-14

### Fixed

- **Running the embedded Agentlas OS can no longer invalidate the signed app.**
  Every production Python launch now forces bytecode writes off after caller
  environment merging and points the defensive cache prefix at Agentlas
  `userData`, outside the signed `Resources` tree. The release gate executes a
  synthetic Agentlas OS package from a bundle-shaped fixture and fails if any
  `__pycache__` or `.pyc` appears below `Resources`. The signed macOS pipeline
  also imports the packaged bridge, runs the real embedded Stormbreaker harness,
  and repeats `codesign --verify --deep --strict` on that exact `.app` before
  notarized artifacts can publish.
- **The embedded Agentlas OS pin is current again.** Desktop compatibility,
  macOS signing, Windows/Linux packaging, and the embedded-runtime gates now
  agree on Agentlas OS v1.1.23. This includes the v1.1.22/v1.1.23 Windows
  Stormbreaker and native harness corrections instead of continuing to package
  v1.1.21. The mutable tag is also bound to exact commit `d121a703`, so a moved
  tag or a second-fetch mismatch fails before packaging. Ignored `.env`, key,
  signing, credential, local-memory, and ontology-runtime files can no longer
  bypass that Git pin: the source guard rejects them, both builder configs deny
  them, and `afterPack` fails closed if any reaches the public app Resources.

## 0.8.19 — 2026-07-14

### Included

- **The complete 0.8.18 Memory-boundary repair ships in this replacement
  release.** The 0.8.18 Linux candidate passed and staged correctly, but the
  Windows release runner remained alive after its new Mobile security tests.
  The prerelease was never promoted to stable/latest.

### Fixed

- **Windows Mobile security gates terminate deterministically.** Both new
  Electron fixtures close their native SQLite handle before deleting the temp
  store, retry Windows filesystem cleanup, and always call `app.exit` even when
  cleanup reports an error. This prevents a passing test from waiting until the
  release job timeout because Windows still owns `agentlas.sqlite`.
- **A future Windows gate hang now fails fast.** The runtime/Mobile contract
  step has a 15-minute ceiling inside the existing 45-minute package job, so a
  single leaked fixture cannot consume the entire release window or leave the
  signed macOS publisher waiting indefinitely for a missing Windows asset.

## 0.8.18 — 2026-07-14 (withdrawn Windows CI candidate; never stable)

### Included

- **The complete 0.8.17 security and provider-health changes ship in this
  replacement release.** The 0.8.17 source tag failed its Experience Ontology
  release gate before signing, notarization, packaging, or public publication,
  so the public stable channel remained on 0.8.15.

### Fixed

- **Interactive Desktop firm chats learn again in `read` mode.** The Mobile
  security work accidentally treated every firm `read` as an unattended
  restricted run and skipped the agent's private Memory/Experience curation.
  Desktop read chats now retain attributable agent experience in the private
  database, while project-local `.agentlas` files still require `write` or
  `full` permission.
- **Restricted and borrowed runs retain the intended privacy boundary.** Mobile
  and unattended read runs strip model-emitted Memory controls and write only
  content-free audit counts. Borrowed synthesis uses its effective runtime
  permission; read-only synthesis cannot create project memory files or claim
  a participant's experience, while write-capable project work keeps its
  existing scoped curation behavior.
- **The release gate now tests both sides of the boundary.** It requires normal
  Desktop firm reads to create attributable durable learning and restricted
  firm reads to remain ephemeral with Memory control blocks removed from UI
  output.

## 0.8.17 — 2026-07-14 (failed release candidate; never published)

### Security

- **Mobile remote execution is read-only in this replacement release.** A phone
  can start and steer chats, but `write` and `full` are rejected before a run is
  created. Write-capable work must be approved and started on Desktop.
- **The working folder is a main-process capability, not a Mobile parameter.**
  Desktop captures the existing chat folder's canonical path and filesystem
  identity, carries that immutable binding through start and queued steering,
  and revalidates it before every runner. Folder clearing, replacement, prompt
  path injection, and mutable chat/project races fail closed.
- **Mobile read runs use only runtimes with a proven non-mutating boundary.**
  BYOK and Ollama receive text/images over their model protocols and remain
  available. Codex, Claude Code, Gemini/Antigravity, and Grok fail closed for
  Mobile and unattended reads on every platform until a release-gated host-file
  denial proof exists for those local CLI runtimes.
- **Restricted read-mode is explicit about its current limit.** BYOK/Ollama can
  answer from the text, curated context, and images Agentlas sends, but cannot
  open arbitrary local project files. The system prompt forbids invented file
  inspection and asks for the needed content to be pasted or attached.
- **Restricted reads do not inherit local power.** User/project dotenv values,
  unrelated vault secrets, local CLI config, rules, skills, plugins, MCPs,
  CLI-owned memory, and browser/computer-use features are not injected into the
  runner or model context. A selected BYOK provider key is used only by Main as
  the HTTP transport credential and is never prompt content. Agentlas may supply
  its curated read context, but model-emitted memory blocks are stripped and no
  Memory, Experience, or Ontology mutation occurs; only content-free audit
  counts remain.
- **Automation authority is durable.** Schema 64 stores each Automation as
  `read` or `write`; the scheduler, workflow graph, and failure optimizer retain
  that exact permission. Legacy and normal Desktop-created Automations remain
  explicit `write`, while malformed or forbidden `full` values fail closed to
  `read`.

### Fixed

- **A complete usage-snapshot IPC failure is visible and recoverable.** The
  Dashboard shows a concise load error with an accessible retry action instead
  of silently leaving the LLM usage panel looking empty. Provider-specific
  contracts remain honest: Antigravity exposes no counter, and Grok exposes
  only a confirmed 402 exhaustion state rather than an invented percentage.
- **Gemini and Grok provider state no longer goes stale or races.** Gemini's
  retired official client switches once to the installed Antigravity CLI;
  Grok's real 402 balance exhaustion remains a provider error, not a fake usage
  window. Provider retry is allowlisted, single-flight, cooldown-bound, and
  guarded against out-of-order snapshots. A stale receipt cannot hide a newly
  installed CLI, and raw provider errors never cross into the renderer.
- **Creating a Mobile chat binds its selected project before the first run.**
  Desktop resolves and verifies the host-owned project folder immediately;
  unavailable or replaced folders fail before a chat row is created, while an
  explicitly global chat stays unbound.
- **Interactive agent-group chats keep the user's selected runtime.** The
  stronger restricted-read profile is derived only for Mobile and unattended
  read Automations, not from the chat's `division` shape alone.
- **Codex write mode now stays inside its workspace sandbox.** New and resumed
  Codex runs map `write` to `workspace-write` and reassert the sandbox on resume.
  Only an explicitly approved Desktop `full` run may bypass the sandbox.
- **A partial cross-platform upload can no longer become `latest`.** Windows and
  Linux assets stage as a prerelease; stable/latest promotion occurs only after
  the signed and notarized macOS publisher verifies the complete required asset
  set. Missing assets or timeout leave the release non-stable.

## 0.8.16 — 2026-07-13 (withdrawn security candidate; never stable)

- Windows and Linux candidate assets are retained only as audit evidence. The
  signed macOS workflow was cancelled before certificate restore, signing,
  notarization, packaging, or publication; no 0.8.16 Mac asset exists.
- The candidate was withdrawn after review found that a read chat could emit an
  Automation block which was persisted as an enabled write-capable scheduled
  run. 0.8.17 replaces the candidate with a read-only Mobile boundary and a
  durable per-Automation execution permission.

## 0.8.15 — 2026-07-13

### Included

- **The Mobile composer parity work from the unpublished 0.8.14 release
  candidate ships here.** The public 0.8.15 artifacts include its authenticated
  Desktop composer bridge, while keeping secrets and absolute paths inside the
  Desktop main-process boundary.

### Fixed

- **Packaged Stormbreaker now uses the same Agentlas OS contract as source and CI.**
  Desktop bundles Agentlas OS v1.1.21, derives the local engine default from the
  package compatibility contract, and executes the real embedded Goal + UltraCode
  harness before any release can package or publish.

- **Gemini chat recovers instead of dying on a retired client or a damaged OAuth file.**
  Agentlas safely backs up and repairs recoverable trailing bytes in Gemini credentials,
  recognizes Google's `UNSUPPORTED_CLIENT` response, and switches once to an installed
  Antigravity runtime using its real headless prompt contract. The Dashboard states
  plainly that Antigravity works while subscription usage is not exposed.
- **Grok balance exhaustion is no longer mislabeled as a healthy connection.** Actual
  HTTP 402 inference failures become a concise chat error and a red 100% exhausted
  Dashboard window with a link to Grok Settings. Agentlas does not invent a reset time
  or scrape private account pages when the CLI provides neither.

## 0.8.14 — 2026-07-13 (release candidate only; not published)

### Added

- **Agentlas Mobile can remotely use the complete Desktop chat composer.**
  Authenticated phones can select runtimes, models and effort, set run
  permissions, use Plan, Goal and Apps, attach images, switch agents, bind Hub
  agents, enable continuous or Swarm execution, preview automatic routing, and
  manage conversation context through the same main-process authority as the
  Desktop UI.
- **Existing chats can switch working location from Mobile.** A phone may bind
  a chat to an existing Desktop project folder or return it to global chat;
  only the folder basename crosses the bridge and absolute paths remain local.

### Security

- Mobile composer actions remain on the strict RPC allowlist with replay
  protection, bounded images, callable-Hub validation, active-run guards, and
  secret-free projections.

## 0.8.13 — 2026-07-13

### Added

- **Experience and Taste are agent-scoped assets instead of hidden chat
  history.** My Agents shows curated memory, candidate collection, privacy
  blocks, exact Experience/Taste releases, loadout state, and a 3D relation map
  for each installed agent.
- **Ontology Chips keep an independent ownership and attachment lifecycle.** A
  base agent and a chip retain separate release IDs and entitlements; purchase
  never auto-attaches, and an exact compatible release requires an explicit
  next-session decision.
- **Desktop, Terminal, Web/Hub, and Mobile share privacy-safe contracts.** Raw
  prompts, transcripts, credentials, local paths, private media, and base-agent
  package bytes are excluded from portable chip assets and Mobile projections.

### Changed

- Existing local memory and historical chat-linked activity are surfaced
  without retroactively claiming they were verified Experience or final-agent
  execution evidence.

## 0.8.5 — 2026-07-12

### Fixed

- **Oberon shows the real connection state for every image and video engine.**
  The main-process status API now probes the full provider catalog instead of
  returning only the three globally selected providers, so an OAuth-ready Grok
  image/video stack is labeled connected rather than login required.

## 0.8.4 — 2026-07-12

### Fixed

- **Oberon now uses Grok Imagine for the selected cut-image and video engines.**
  Grok-generated keyframes flow into image-to-video rendering and the existing
  clip assembly/delivery pipeline instead of being relabeled as Codex or blocked
  behind the Veo-only renderer.
- **Grok CLI 0.2.93 media jobs start reliably without widening host access.**
  The broken headless tool allowlist is replaced by the strict OS sandbox plus
  explicit shell/edit denials, while prompt files, session harvesting, cleanup,
  OAuth-only subscription billing, and unrelated-secret isolation remain gated.

## 0.8.3 — 2026-07-12

### Added

- **채팅 실행이 Claude Code 데스크탑처럼 살아 움직입니다.** ✳ 글리프 스피너
  상태줄이 경과 시간·라이브 토큰 수·생각 문구("생각 중…"→"아직 생각 중…"→
  "더 생각 중…"→"거의 다 생각했어요…", 종료 후 "N초 동안 생각함")를 실시간으로
  보여주고, 도구 실행은 본문 문단 사이에 "읽는 중 ›" 라이브 라벨 →
  "실행됨 명령 N개, 읽기 파일 N개 ›" 접힘 요약으로 끼워집니다. 행을 클릭하면
  읽은 파일이 우측 파일 뷰어로 열립니다.
- **질문 시트가 영상 UX로 다듬어졌습니다.** 제출 ↵ 버튼, 기타 숫자키 포커스,
  답변 후 질문+답 인용 카드(원문 스캐폴드 버블은 숨김, 재로드 시 질문별 답 복원).
- **메시지 호버 액션** — 복사 아이콘 + 읽어주기(TTS).

### Fixed

- **완료 순간 중간 해설이 사라지던 문제.** claude CLI의 result가 마지막 메시지만
  담아 스트리밍 전사본을 덮어쓰던 것을 전사본 우선으로 수정했습니다.
- codex 도구 행 중복(command_execution 완료 미인식), 모델 팝오버가 트리거
  반대편에 열리던 문제, 실행 중 채팅 재진입 시 경과 시간이 0초부터 다시 세던
  문제를 함께 수정했습니다.

## 0.8.1 — 2026-07-12

### Fixed

- **Grok Imagine is visible again in multimodal settings.** The image and
  video choices reuse the existing official Grok CLI/OAuth media boundary and
  remain explicit selections, so the automatic provider order is unchanged.
- **The catalog regression is release-gated.** OAuth readiness, provider
  round-tripping, and the built Settings UI now verify both Grok entries.

## 0.7.46 — 2026-07-12

### Fixed

- **The live Hub status regression gate is deterministic on hosted Linux.**
  Normal loopback catalog responses use a CI-safe deadline, while the dedicated
  slow-endpoint case still proves that production readiness checks remain
  bounded well below the 15-second catalog request timeout.

## 0.7.45 — 2026-07-12

### Fixed

- **The v0.7.44 mobile and studio work now ships with the full production
  stabilization line.** Browser scrolling/profile ownership, durable drafts,
  chat routing, updater continuity, Electron 43, and the signed-release gates
  from v0.7.43 are integrated instead of being silently rolled back by the
  parallel release history.
- **Dashboard readiness reports real evidence.** Agentlas OS reads the active
  runtime `RELEASE`/manifest version instead of showing Python, CLI versions are
  parsed across Claude/Codex/Gemini/Grok output formats, and an explicit full
  check bypasses stale runtime caches.
- **Hub status no longer treats a five-minute catalog cache as a live
  connection.** Bounded, single-flight catalog probes distinguish live,
  partial, cached, and offline states without unrelated Firm/Bundle failures
  overwriting the Dashboard result.
- **Unverified Grok media stays fail-closed.** The official Grok CLI remains a
  supported text runtime, while image/video options stay hidden until the CLI
  exposes a verifiable production capability.
- **Release identity is now atomic.** Tag, `package.json`, both package-lock
  version fields, embedded Agentlas OS, update compatibility, and
  `HEPHAESTUS_REF` must agree before any platform can publish.

## 0.7.44 — 2026-07-12

### Added

- **Desktop-to-mobile pairing foundations** add a local TLS bridge, scoped
  device authority, replay protection, sanitized projections, and Settings QR
  management without moving the LLM runtime to Agentlas Cloud.
- **T-rex and Oberon generation paths** gain stronger active-runtime routing
  and preserve the supported Grok text model stack.

## 0.7.43 — 2026-07-12

### Fixed


## 0.7.42 — 2026-07-12

### Fixed


## 0.7.41 — 2026-07-12

### Fixed


## 0.7.40 — 2026-07-12

### Fixed

- **Cross-platform release gates follow Electron 43's install contract.** Linux
  CI installs the lazy Electron platform binary before configuring the SUID
  sandbox helper, and fails closed instead of bypassing Chromium's sandbox.

## 0.7.39 — 2026-07-11

### Added

- **Oberon opens as a production console, not a marketing hero.** Seven real
  production gates, execution boundaries, saved local projects, and one clear
  start action replace the decorative demo surface. T-rex gains source-safe
  attachments, resilient AI content generation, and select-to-edit.
- **Official xAI Grok CLI is available as a text runtime.** Agentlas uses the
  official OAuth-capable CLI contract, keeps prompts out of process arguments,
  and parses streaming output without exposing private thought events.

### Fixed

- **Dashboard LLM connections stay visible above the fold.** A stale collapsed
  preference can no longer hide the connection and usage panel.
- **Browser explanations reflow and scroll correctly.** Long structured
  explanations remain readable in narrow windows, and the browser surface
  accepts normal wheel scrolling.
- **Draft and retry paths preserve user work.** Document Studio restores local
  drafts, Prompt Store retains failed starts for retry, Settings isolates
  partial provider failures, and Startup Studio receives the idea entered on
  launch.
- **Chat no longer waits on unrelated metadata.** A slow Hub, MCP, generated-App,
  or Keychain/env read cannot leave a valid local agent chat disabled, and a
  delayed agent switch cannot undo a newer auto-routing choice.
- **Telegram and updater transitions are bounded and recoverable.** Telegram
  requests have finite deadlines and binding creation compensates Keychain/DB
  failures; accepted Windows updates relaunch the app explicitly.
- **Grok media is fail-closed.** The installed official CLI does not expose a
  verifiable image/video capability, so T-rex, Oberon, and multimodal settings
  no longer advertise Grok Imagine as ready. Grok text chat remains available.
- **Desktop and Terminal keep an explicit product boundary.** Documentation and
  regression gates point to the independent Agentlas Terminal repository
  instead of the removed Desktop CLI mirror.
- **The packaged shell is back on a supported security line.** Electron moves
  from the end-of-life 33 line to 43.1.0, the packaging toolchain moves to
  26.15.6, the SQLite binding moves to its Node 24-compatible line, and PostCSS
  is pinned above the current escaping advisory.

## 0.7.34 — 2026-07-11

### Added

- **Hub bookmarks now follow the signed-in Agentlas workspace.** Desktop keeps an
  account-scoped local cache and offline outbox while the Web bookmark API remains
  canonical. Fresh snapshots propagate immediately to Dashboard, the organization
  tree, Marketplace, Agent Groups, and Chat without waiting for a remount or polling.

### Fixed

- **Hub calls fail closed against live authority.** A bookmark, stale registry row,
  refused bundle, empty response, or partial task force can no longer be presented or
  executed as a generic borrowed expert. Explicit borrowed agents and saved groups are
  revalidated on every invocation, and remote package instructions stay in user input
  rather than being promoted to a system prompt.
- **Long automations keep an owned, recoverable lease.** Active runs renew their lease,
  persist throttled progress, stop when ownership is lost, and recover only after more
  than four hours of real silence. Removing an automation now removes its run
  projections atomically; the v52 migration clears historical orphan rows and closes
  abandoned running snapshots without touching live work.
- **Updates capture continuity only after mutable background work settles.** New
  automation dispatch and Hub bookmark sync are fenced and drained before the updater
  snapshots the database. Cancelled or failed installs resume those writers; accepted
  installs keep them quiesced through restart.
- **Release jobs use exact tagged source and narrowly scoped credentials.** Manual and
  tag releases validate strict SemVer, require `HEAD` to match the tag commit, disable
  persisted checkout credentials, keep signing/Railway/publish secrets on only the
  steps that need them, and use the dedicated cross-repository release token.
- **Pre-mobile production regressions are executable gates.** v52/v53 migrations,
  bookmark account switching, automation lease loss, updater continuity, borrowed Hub
  refusal, child-process `EPIPE`, browser ownership/scroll, Build registration, and
  renderer roster readiness run before signed packaging.

## 0.7.33 — 2026-07-11

### Added

- **Site Studio now keeps a durable design conversation.** Generate, inspect,
  select, revise, and version screens with live user-facing feedback, then hand
  an immutable design revision into Build without overwriting an active build.
- **Agent Trust readiness is visible on Dashboard.** The runtime panel reports
  the actual local engine, host runtimes, Cloud session, and Hub callability
  boundaries without presenting package security grades as creator reputation.

### Fixed

- **A successful Build becomes a local asset immediately.** Registration no
  longer waits on a second unbounded LLM classification. A passed package is
  committed to the installed-agent registry and, for teams, its firm and org in
  one transaction; Dashboard, My Agents, and Chat reconcile without reload in
  both fast and delayed completion paths.
- **Agent names are not mistaken for hidden system workers.** User-owned agents
  named “Orchestrator”, “App Builder”, “Packager”, or “Governance” follow the
  explicit visibility field. Background built-ins remain hidden.
- **Re-import and security transitions stay consistent.** Concurrent automatic
  and manual imports are single-flight, stale Build completions cannot mutate a
  newer session, a passed re-scan resumes registration once, route rollback is
  atomic, and team-to-single changes remove obsolete organization projections.
- **Chat reset is an atomic context reset.** `/clear` removes messages and every
  local runtime resume pointer together, rejects active runs, invalidates stale
  recap/steering state, and keeps the approved working folder. Completed run
  receipts collapse while failed or interrupted receipts remain open.
- **Site and T-rex state survive real product transitions.** Site transcripts
  use atomic replacement and surface corruption instead of overwriting it;
  project operations remain locked across page remounts; T-rex labels and model
  choices follow the selected language.
- **Signed release gates cover the new contracts.** macOS release CI now blocks
  on local import, Build roster synchronization, Site Studio durability, Chat
  reset, T-rex locale, automation watchdog, browser ownership, Hub bookmark,
  and Runtime Readiness regressions.

## 0.7.32 — 2026-07-11

### Fixed

- **Automation timeouts distinguish a hang from a long tool.** An idle runner still
  stops after 480 seconds without events, while a known active tool gets a separate
  1,200-second silence budget. This keeps genuine hangs visible without aborting a
  healthy build, render, or browser action merely because the tool emits no interim
  semantic events.
- **Closed child pipes no longer crash the Electron main process.** Runtime prompt
  delivery, Document Studio, T-rex, and the generated Browser MCP launcher now guard
  early child exit and late stdin/stdout writes, including asynchronous `EPIPE`.
- **Hub bookmarks stay callable in Chat immediately.** A delayed mount-time bookmark
  snapshot or transient IPC read failure can no longer erase a bookmark event from
  the `@` autocomplete list.

## 0.7.31 — 2026-07-11

### Fixed

- **Reliable dedicated-browser login handoff.** Agentlas now settles transient
  macOS process snapshots before classifying CDP port 9222, shares concurrent
  ownership checks, serializes login-window requests, and only calls a listener
  “external” after a persistent verified mismatch. Uncertain and foreign states
  remain fail-closed; the immediate local error keeps the precise failure while
  durable activity logs store only credential-safe reason codes. Legacy browser
  rows containing URL userinfo are removed or redacted before they reach the UI.
- **Browser screen interaction.** Sign-in buttons expose a pending state and
  reject duplicate clicks. The add-site dialog owns its scroll area on short or
  zoomed windows, while the main Browser screen keeps native wheel behavior.
- **Compatible dependency security patches.** Updates the locked Hono, Next.js,
  form-data, shell-quote, js-yaml, and temporary-file packages within their
  existing supported ranges, removing the critical audit findings without a
  forced Electron or packaging-stack major upgrade.

## 0.7.28 — 2026-07-10

### Added

- **Current Codex/GPT model discovery.** Desktop reads the models exposed by the
  signed-in Codex runtime—including current GPT family previews—then preserves
  the chosen model and provider across refreshes without inventing unavailable
  choices.
- **Durable agent and project boundaries.** New run identities, project-scoped
  memory selection, filesystem capabilities, and recovery metadata keep agent
  work portable without leaking one project, task force, or secret into another.

### Fixed

- **Browser actions fail closed.** Payment and unsafe-code actions can no longer
  bypass explicit approval when the approval surface is unavailable. Browser
  passwords are never captured, personal Chrome profiles are never copied, and
  failed legacy Keychain cleanup stays visible and retryable.
- **Safe file access.** File reads require a picker, drop, project, or workspace
  grant; real-path containment blocks traversal and symlink escapes, including
  local media URLs.
- **Data-preserving database repair.** Orphaned chats with messages, run history,
  custom titles, or prior use are recovered under private placeholder agents;
  only truly empty generated shells are removed. Foreign-key integrity remains
  clean after migration and restart.
- **Reliable updates and automation.** SemVer precedence, signed DMG continuity,
  staged replacement/rollback, bounded downloads, finite scheduler settings,
  leases, watchdogs, and visible failure feedback replace silent or unsafe paths.
- **Chat and generated-app UX.** Empty-state guidance, attachment errors, drag
  feedback, copy confirmation, scroll handoff, IME-safe submission, steering,
  single-stop behavior, and generated-app routing now match the actual desktop
  bridge on light, dark, desktop, and compact layouts.
- **Build and borrow continuity.** Builder interviews survive cancel/failure,
  borrowed task-force memory stays scoped, generated apps remain callable from
  chat, and the mock bridge is checked against all 288 preload methods.
- **Hephaestus v1.1.12 embedded.** Desktop release jobs pin the digest-verified,
  rollback-safe Agent OS runtime used by Codex, Claude Code, Gemini, and other
  supported hosts.

## 0.7.27 — 2026-07-10

### Added

- **Current CLI model choices.** Adds friendly labels for Claude Fable 5,
  GPT-5.6 Sol/Terra/Luna previews, and Grok 4.5 when the corresponding runtime
  makes those models available.

### Fixed

- **Model pickers follow the signed-in CLI.** A non-empty discovered model list
  is now the source of truth; the built-in catalog supplies labels and tags, and
  is used as a fallback only when discovery is unavailable. This prevents a
  model such as Grok 4.5 from appearing before the installed CLI advertises it.
- **Codex model selection survives runtime refresh.** The saved Codex model is
  restored into runtime state and its choices remain available after detection.

## 0.7.22 — 2026-07-08

### Fixed

- **Stall watchdog for automations.** Runs that hang mid-way (process alive, no runner
  events) previously showed nothing until the 30-minute node timeout. Both the legacy and
  graph paths now auto-abort after 8 minutes of event silence (configurable via
  `AGENTLAS_AUTOMATION_STALL_MS`), which routes the run into the failure feedback +
  Runtime Doctor path immediately.
- **Teams actually appear in the agent picker.** 0.7.20 fixed the page-level filter but
  the picker component re-filtered teams out internally — team entries were still missing
  from the top-left picker and its search. The internal re-filter now keeps teams;
  callers decide inclusion.
- **Teams appear in the sidebar agent list.** The left sidebar filtered out team
  (multi-agent) entities entirely, leaving users who mostly install teams with an
  empty-looking agent list.

## 0.7.21 — 2026-07-08

### Fixed

- **Automations no longer fail silently or retry forever.** Every failed run now posts
  the failure reason into the automation's chat as a system message. Three consecutive
  failures auto-pause the automation (with an OS notification) instead of re-running the
  same prompt on every schedule tick.
- **Runtime Doctor: poisoned runtime plugin configs are auto-repaired.** A codex CLI
  update silently auto-enabled curated plugins (e.g. Notion) whose unauthenticated OAuth
  remote MCP servers made every codex run die with `AuthRequired` fatals / exit 1 —
  killing all automations for users who never touched those services. The new
  deterministic Runtime Doctor matches the failing host from stderr against the plugin
  cache and disables exactly that plugin (with a config backup), then the automation
  retries on its next slot.
- **System Optimizer second-tier diagnosis.** Repeated failures the Doctor cannot
  classify trigger a one-shot LLM diagnosis run (max once per 6h per automation) that
  audits runtime CLIs, MCP/plugin config, macOS permissions, and environment, and
  reports a structured repair plan into the same chat.
- **Codex engine model pinning.** The app-selected model/effort is now passed to the
  codex CLI explicitly (`--model` / `-c model_reasoning_effort=`). Previously it was
  never forwarded, so machine config — or a codex update's changed built-in default —
  silently decided which model ran.
- **Chat streaming.** Token-delta typewriter reveal (adaptive rAF, snap guard for large
  chunks), steering no longer wipes the in-flight assistant message, and aborted partial
  output is persisted to the chat instead of vanishing.
- **Outputs panel.** Generated files can be revealed in Finder/Explorer via a new
  show-in-folder action; hidden `.agentlas/outputs` artifacts surface correctly.

## 0.7.19 — 2026-07-07

### Changed

- **Terminal CLI surface split out of Desktop.** Removes the bundled desktop terminal
  CLI/runtime surface and its install/test hooks so the desktop app can ship without
  the old in-app terminal install button path.
- **Browser surface English localization.** The Browser page, site cards, add/edit
  modal, activity log labels, approval sheet, and browser-action error outputs now
  respect the active locale instead of leaking Korean into English sessions.
- **Release feed cleanup.** Keeps the macOS packaging path focused on app artifacts
  and update metadata after the terminal CLI removal.

## 0.7.17 — 2026-07-07

### Security

- **Enterprise upload content-safety gate.** Bundles the Hephaestus v1.1.6 engine
  (up from v1.1.1), which hardens `hep-upload` against malicious agent packages.
  The sanitizer now defeats modern prompt-injection obfuscation — homoglyphs,
  leetspeak, zero-width/bidi characters, Unicode Tag-block smuggling,
  separated-letter tricks, and injections split across lines — and detects
  injection/exfiltration in English, Korean, Chinese/Japanese, and major
  European languages, plus secret-exfiltration beacons and high-value credential
  access. It removes only high-confidence attacker directives line-by-line while
  keeping and flagging ambiguous, negated, quoted, or descriptive content, so
  legitimate agent quality is preserved and packages still publish. Verified
  against 139 adversarial vectors (100% stripped) with 0 false positives on 35
  realistic benign samples.

## 0.7.1 — 2026-07-03

### Added

- **Multimodal engine auto-resolve.** Image/video/audio generation now picks a connected
  engine automatically instead of making the agent reason about it at runtime. Default is
  **Auto**: keyless engines first (Codex CLI image_gen, Nano Banana via Antigravity CLI),
  then API-key providers. The chosen engine + readiness is resolved before the run and
  passed to the agent, so it uses it directly. If nothing is connected, the chat shows an
  **"Open multimodal settings"** button instead of the agent flailing with account signup.

### Changed

- **Accumulated fixes from parallel work streams** bundled into this release: automation
  supervisor/health audit, upload Cloud/Hub target selection, chat question sheet, i18n
  leaks, and related desktop UI polish.

## 0.5.9 — 2026-07-01

### Added

- **Automation workflow engine (P0–P2).** Automations are no longer just a prompt on a
  timer. Proper scheduling (full cron + presets + time picker + timezone/DST via croner),
  a **visual node-graph** for every automation (React Flow) that is **auto-generated from
  chat**, condition triggers (file-change, chain, schedule+gate), opt-in launchd
  persistence so schedules fire even when the app is closed, and per-run history. DB
  migrations v33–v35 (graph, schedule spec, timezone, triggers, run history, lease).
- **Parallel workflows.** A chat request can now fan out into **parallel branches**
  (e.g. keyword research → 3 parallel deep-dives → writing → publish). The graph
  generator builds a real DAG with fan-out/fan-in + a layered layout, and the graph
  runner **executes independent branches concurrently** (bounded by the concurrency
  slider), running dependent steps in order. Verified end-to-end in the app.

### Changed

- **Smarter agent import, chat toolbar consolidation, and accumulated fixes** from
  parallel work streams (Oberon motion, Trex studio, Hephaestus, i18n leaks, capture
  media) are bundled into this release.

### Fixed

- Automation review pass: event-driven triggers no longer get promoted onto a clock
  schedule; "Run now" / trigger fires no longer eat the next scheduled slot; condition
  branches persist correctly; per-node agent targets resolve; chat-generated cron parses;
  fs-watcher no longer drops modify events on rename collisions. Removed the confusing
  "completion evidence" runtime note.

## 0.5.8 — 2026-07-01

### Added

- **Autonomous swarm mode (🐝).** Turn one chat into an emergent multi-agent swarm:
  a seed task splits into sub-tasks, workers run in parallel and spawn more work as
  the graph grows, then a synthesizer merges everything into one answer. Safety caps
  (max tasks/rounds, deadlock and infinite-spawn guards) protect your machine and
  wallet; Stop skips the final synthesis to save cost.
- **Continuous live mode ("계속 라이브로").** Keeps the same chat streaming live
  across many execution passes instead of stopping at the 3-pass limit — long,
  uninterrupted autonomous work in one window. Each pass is saved immediately so a
  disconnect never loses progress.
- **Spec-aware concurrency slider (Settings).** How many agents run at once is no
  longer a hardcoded 4. The app reads your CPU/RAM and shows a recommended value;
  a slider (game-graphics-settings style) lets you scale up or down, with a warning
  when you go above the recommendation.

### Changed

- **Chat toolbar consolidated into the + menu.** The bottom bar no longer scatters
  buttons when the window is resized. `/` and `@` moved into the + menu as
  **명령어 (command)** and **에이전트 부르기 (agent call)**; Hephaestus modes
  (find-agent, Stormbreaker, network) moved in too. Active modes show as removable
  chips next to +. The non-functional "앱 생성" entry was removed.
- **Smarter agent import.** Selecting a folder now scans nearby directories for an
  actual agent (looks for `.agentlas/` and other agent markers) instead of blindly
  registering the exact path — and explains *why* when a folder isn't an agent,
  rather than silently showing "no members."

## 0.5.7 — 2026-07-01

### Added

- **Connect GLM, Kimi, and DeepSeek in one click.** New BYOK providers that speak
  the Anthropic Messages API — Settings shows each with a preset endpoint, so you
  paste only the key and the base URL is filled in automatically. GLM (Z.ai) and
  Kimi (Moonshot) coding subscriptions work through their keys; DeepSeek runs
  pay-as-you-go. Routed through the existing Anthropic runner with a per-provider
  preset (`ANTHROPIC_COMPAT_PROVIDERS`).
- **Studio apps (Trex) + Oberon motion.** New agent-built app surfaces bundled in.

### Changed

- **Antigravity CLI.** The Gemini runtime now prefers the Antigravity (`agy`) CLI.
- **Bundled Hephaestus engine → v1.0.5.** Named multi-agent borrow (borrow every
  specialist the operator names) + a temporary orchestrator directive for
  multi-specialist requests.

### Fixed / Performance

- **Big CPU/RAM cleanup for low-end machines (27 files).** Visibility-aware
  polling that pauses when the window is hidden (approval/notification polling
  stays live), runtime child-process listener-leak cleanup, bounded concurrency
  for firm-org and app-factory work, process-group kill + tracking for Oberon
  keyframe and App Factory browser spawns, updater timer `unref` + before-quit
  cleanup, and render hot-path memoization (Bubble/Sidebar/Markdown).

## 0.5.6 — 2026-07-01

### Changed

- **Calmer chat surface for simple runs.** A plain single-agent run now shows a
  one-line status instead of agent cards, the org tree, and internal Stormbreaker
  loop events (armed / scope-lock / route) — those internal events are filtered
  out of the inline status. The card / network view is reserved for runs that
  actually fan out (2+ agents, borrowed Hub task forces, saved agent groups). The
  stop control stays on both the inline status and the input box and still cancels.
- **Resizable chat sidebars.** The left navigation and the right output panel can
  be dragged to resize, with min/max bounds and the width remembered per side.
- Retired the orphaned `/apps/generated` page: visiting it now redirects to Apps,
  and the right-panel output list and `@`-mention no longer link into it.

### Security

- **Main-process hardening (from a Hermes Desktop infra comparison).** Added a
  `will-navigate` guard (the app window can only navigate within `agentlas://` or
  the dev server; external links open in the system browser), a deny-by-default
  permission handler for unused device/sensor capabilities (clipboard and
  notifications stay allowed), and validation of `config:setCustomBaseUrl` (https,
  or http only on localhost/LAN) so a compromised renderer can't redirect the BYOK
  base URL and exfiltrate the API key. Each change was adversarially reviewed for
  side effects before landing.

### Fixed

- The engine now classifies a missing-Python-dependency exit as an actionable
  error and invalidates its cached interpreter/root on structural spawn failures,
  and the renderer auto-recovers from a renderer crash (bounded reload budget).
- Routing plugin-exclusion is carried in the bundled engine for this build, so the
  earlier "make this not look AI-written → Shopify plugin" misroute no longer
  appears (it now surfaces the copywriter agent).

## 0.5.5 — 2026-06-30

### Security

- **Main-process hardening (from a Hermes Desktop infra comparison).** Added a
  `will-navigate` guard so the trusted app window can only navigate within
  `agentlas://` (prod) or the dev server — external links open in the system
  browser instead. Installed a deny-by-default permission handler for
  device/sensor capabilities (geolocation, media, USB/serial/HID, display
  capture) the app never uses, while leaving clipboard and notifications allowed.
  Validated `config:setCustomBaseUrl` (https, or http only on localhost/LAN) so a
  compromised renderer can't redirect the BYOK base URL and exfiltrate the API
  key. Each change was adversarially reviewed for side effects before landing.

### Changed

- **Chat input now grows with what you type.** The composer textarea auto-expands
  from a two-line minimum up to a bounded height (then scrolls internally), and
  collapses back after sending — instead of staying a fixed two rows.

### Fixed

- Routing plugin-exclusion fix now needs to ship in the bundled engine: the change
  lives in the Hephaestus source/runtime but the packaged app carries its own
  bundled engine, so it only takes effect on a rebuild (or once the fix lands in
  the canonical Hephaestus the build clones).
- Packaged builds now pin the embedded engine to Hephaestus `v1.0.4` instead of
  a moving `main` checkout, so the signed app, Windows/Linux builds, and CLI
  runtime release can be traced to the same engine tag.

## 0.5.4 — 2026-06-30

### Added

- **Code map (RECALL layer): the agent can now find code without scanning the
  tree.** On first attach to a project, a compact code-map is generated in the
  background (`<project>/.agentlas/code-map/`) indexing symbols, references,
  modules, entry points and docs. Its seed (modules / entry points /
  most-referenced symbols) is injected into the per-turn memory context, so the
  model orients in a large codebase instead of grepping blindly. Generation is
  best-effort and non-blocking; reading is fully guarded, so a missing or partial
  map never affects a run. The zero-dependency generator is bundled with the app
  (`electron/memory/code-map-gen.mjs`).

### Changed

- `buildMemoryContext` now appends a `### Code map` section alongside project
  soul, sitemap and curated memory when a project map is present.
- **Smoother chat streaming.** Streamed agent text now reveals at a steady cadence
  instead of jumping in whenever a large token chunk arrives. A buffered reveal
  (`useSmoothReveal`) advances the visible text toward the received buffer each
  animation frame, so the answer flows out evenly; it snaps to the full text the
  moment the turn completes, and reading is unaffected when not streaming.
- Renamed the chat router chip from `에이전트 찾기` to `알아서 에이전트 부르기` and
  removed hardcoded tour-source labels from the live workspace.
- Chat and project page tours no longer auto-open over active work; they remain
  available through the help menu.
- Local image outputs and file paths now render as first-class media in the chat
  stream and can open in the right-side preview panel.

### Fixed

- **Chat no longer gets stuck on "working…" after a run finishes.** A fast or
  early-completing run could emit its `final` event (and the active-chats
  broadcast) before the renderer had set the run id and subscribed, so the live
  view never cleared `busy` and the elapsed timer climbed indefinitely — even
  though the answer was already persisted (visible after navigating away and
  back). Added a watchdog that, while a turn is in progress, periodically checks
  the main process's active-run list and reconciles from history the moment that
  run is gone, so a missed completion clears within ~1s instead of hanging.
- **Routing no longer recommends a plugin as an agent.** The local router pooled
  the cached plugin catalog (`type: plugin`, e.g. `plugin/shopify-dev`) together
  with real agent/team cards, so a generic-vocabulary lexical match (e.g. the word
  "AI" in a request) could confidently route to a plugin — "make this not look
  AI-written" was recommending the Shopify plugin at score 15.3. Plugins are tools
  an agent loads via `required_plugins`, not route targets, so they are now
  excluded from the agent route pool. Same request now correctly surfaces the
  `no-ai-slop-copywriter` agent that the plugin's spurious score had been hiding.
- **Agent-call autocomplete no longer jumps away from the hovered or keyboard-selected
  row.** Autocomplete active state now resets only when the actual trigger/query
  changes, not on every parent render.
- **Explicit `@agent` selection disables automatic routing.** Choosing an agent
  directly clears the recommendation mode so the selected agent is the one that
  runs.
- **Recommendation-sheet controls now keep the user in flow.** `다른 에이전트 찾기`
  reruns route preview without closing the sheet, and `추천 없이 실행` no longer
  forwards a hidden router agent or borrowed-agent payload.
- **Stop is visible and actually cancels.** The chat input and live working card
  expose a stop control, preserve the current run id across metadata refreshes,
  and send cancel even if the stop request races with run-id arrival.
- Gemini CLI launches with a real terminal/color environment and disables default
  extensions for prompt runs; Grok CLI can now load its API key from the local vault
  when the process environment is missing it.

## 0.5.3 — 2026-06-30

### Changed

- **Borrowed Hub task-force permissions now follow the chat permission.** Hub
  agents are no longer hard-forced to read-only in the planner, delegate, or
  synthesis sub-runs. If the user selects read-only, they stay read-only; if the
  user selects read-write or full access, the borrowed task force receives the
  matching runtime permission and MCP/tool bridge for that run while the host
  policy still blocks secret exfiltration and permission escalation.
- Desktop no longer presents an offline in-memory marketplace fallback, and
  offline Hub failures should remain visible as empty/error states.
- Localized the top navigation dropdowns and Library headers so the new Agent
  group path renders cleanly in both Korean and English.

### Added

- Added **Agent group** under the Agent menu: users can drag installed agents,
  org-chart nodes, and live Hub agents into a saved top-level orchestrator group.
  Groups re-resolve members from the latest local org chart and Hub catalog,
  surface route/missing-agent warnings, and allow removing one member without
  deleting the whole group. Saved groups can now start a chat directly; the
  chat stores `agent_group_id` and runs the resolved roster through the local
  task-force orchestrator instead of flattening it into one prompt.

## 0.5.2 — 2026-06-30

### Added

- **Live Hub borrowed task-force execution.** Selecting multiple Hub agents from
  the recommendation sheet now runs a real local orchestrator flow instead of
  flattening them into one prompt: plan per-agent input packets, run each
  borrowed Hub agent in an isolated local sub-session, then synthesize the final
  answer.
- Added visible coordination events for borrowed Hub TF runs:
  `plan → delegate → synthesize`, with per-agent `borrow:<slug>` completion
  markers so the right panel can show the actual handoff.
- Added regression and live smoke harnesses for the borrowed task-force path.

### Security

- Borrowed Hub sub-runs are forced to read-only permission and no longer inherit
  MCP auto-approval config, allowed-tool lists, Codex MCP config args, or vault
  environment variables from the orchestrator.
- Added host-policy prompts for untrusted borrowed directives, secret-file
  refusal guidance, and output redaction for common tokens/API keys/private keys
  across status, tool, partial, and final events.

### Changed

- Recommended pipeline stages now reach the main runtime as an execution
  contract, not only as a placeholder UI stepper.
- Desktop Build copy and README keep the pricing boundary explicit: Build itself
  is 0 Agentlas credits; model usage is the user's runtime/subscription/key;
  Hub Network calls remain separately quoted and credited.

## 0.5.0 — 2026-06-29

22개 UI/기능 항목 + 3차 병렬 검수 + 버그헌터 5스웜 수정.

### Fixed

- **Hub 에이전트를 다시 불러옵니다.** 검색이 존재하지 않는 REST 엔드포인트
  (`/api/marketplace/agents`, 404)를 호출해 항상 비어 있던 문제를, 동작하는 MCP
  `marketplace.search_agents` 경로로 전환하고 결과에 `source` 마커를 부여해
  마켓 화면의 live-hub 필터에 걸러지지 않도록 수정.
- **새 채팅이 무한 기록되던 문제** — 최근/프로젝트/회사 목록이 메시지가 있는
  채팅만 표시(빈 새 채팅은 첫 메시지 전에 기록되지 않음).
- 다크 모드: 베이스 accent/상태 토큰이 라이트 팔레트를 상속해 대비가 무너지던
  문제(올리브 버튼 + 흰 글자, 흐린 placeholder)를 전용 다크 토큰맵으로 교정.
- 멀티모달 fallback·영상 설정을 한 줄 리스트로 정리(활성 행 클리핑 수정).
- 조직도 글자 겹침 + 그룹 "전체 제거" 버튼, 우하단 도움말(?) 영구 숨김(×).
- 검수/버그헌터 후속: 캐시 히트 시 Hub 상태 배지 stale, 마켓 페이저 클램프,
  멀티모달 저장 오류 처리, 조직도 제거 실패 시 목록 새로고침, 대시보드 최근 대화
  폴링 갱신, 스튜디오 벤치 영상 poster/자동재생.

### Changed

- **워크스페이스 좌측 사이드바 병합** — 채팅/프로젝트에서 글로벌 네비(SideNav)가
  사라지던 문제를 해결: 아이콘 전용 SideNav를 채팅 Sidebar와 하나의 레일로 합침
  (에이전트 관리 등 글로벌 진입점 유지).
- **대시보드 전역 오케스트레이터 모델 설정**(엔진/모델/effort) + 최근 대화
  페이지네이션(5개). CLI 활성화 중복 정리.
- **Hub 메뉴 단순화** — 상단 카테고리 섹션 제거, 검색 + 에이전트 카드 + 페이지네이션만.
- **Agentlas Studio 리디자인** — 넷플릭스 그리드 폐기, 컨트롤룸 헤더 + 벤치 + 랙
  구조(라이트/다크 안전). **대시보드 Hub 빌려쓰기**·**다크 모드** 리디자인
  (no-slop-designer, 레퍼런스 그라운딩).
- **프로젝트 단순화** — Ontology UI 제거, 채팅 관리(메모리·활동 공유) 용도로 축소,
  새 채팅 시 프로젝트/일반 선택 팝업.
- 슬래시/앳 힌트 한·영 병기: `/` → 명령어(command), `@` → 에이전트 부르기(agent call).
- 퍼블리싱/Hub fetch 5분 TTL 캐싱.
- 생성물(만든 앱/도구/화면/자료) 라이브러리 라우트 제거. 페이지 투어 카피 재작성.

## 0.4.7 — 2026-06-29

### Fixed

- Restored the left sidebar navigation, which had disappeared after an
  incomplete navigation refactor left `AppShell` hiding `SideNav` on chat routes
  and moved a half-built menu section into the chat `Sidebar`.

### Changed

- Brought back the full grouped left navigation in `SideNav`, porting the 0.4.0
  menu structure onto the current shell: **Dashboard** and **Workspace** as
  top-level items, plus the **Agent Forge** (Build, Agent), **Studio** (Apps,
  Automations), **Hub** (Agent Hub, Publish), and **Environment** (Connection
  Keys, MCP Tools, Apps Library, Tool Library, Surfaces, Assets) groups. All
  labels reuse existing localized `nav.*` keys; all 14 menu routes were verified.
- Removed now-dead query-param branches from the `SideNav` active-state helper.

## 0.4.4 — 2026-06-29

### Changed

- Set Desktop Build pricing to match the BYOK/BYOC model: single-agent builds
  now show 5 credits and multi-agent team builds show 10 credits.
- Added visible Build mode credit badges and kept the desktop surface smoke test
  locked to the new 5/10 credit display.
- Removed public-source hygiene issues from the desktop repo: local absolute
  paths in Oberon tooling, a realistic-looking fake API key in a smoke test, and
  absolute Playwright proof paths are no longer committed.

## 0.4.3 — 2026-06-29

### Changed

- Re-released the desktop app with Hephaestus v1.0.0 as the embedded Agent OS
  engine baseline.
- Preserved the Router Agent runtime injection from 0.4.2 and paired it with the
  v1.0.0 routing engine release so low-confidence Agentlas Hub routing can keep
  its escalation context across the desktop runtime handoff.
- Refreshed the production update feed target for the 100K-agent routing rollout
  after the R2 marketplace index and Atlas vector search path were activated.

## 0.4.0 — 2026-06-28

### Added

- Redesigned the first-run onboarding into a 5-step, Duolingo-style learning path: pick a goal → connect your AI → ask a live guide → hire your first agent → graduate with a day-1 streak.
- Added a live guide step: the AI you just connected answers your real questions right inside onboarding — a real model response, with no demo or fallback answers.
- Added an always-available help button so you can replay the setup or take the menu tour again anytime.
- Added local streaks and milestone tracking that reflect what you actually did during onboarding (no fake rewards).
- Rewrote all onboarding copy in Korean and English for a warmer, clearer first run, keeping product terms (agent, skill, Hub, Stormbreaker) and dropping engineer jargon.
- Added the always-on Stormbreaker Loop as the default execution discipline for non-trivial chat and automation work.
- Added visible `Stormbreaker Loop` activity events to the chat working panel, including armed, scope-lock, route, and final-gate stages.
- Added automatic goal decomposition, work-packet/sub-agent architecture instructions, immediate continuation passes, and hidden `every-30m` long-run continuation automations for loop-worthy work such as app builds, game builds, automations, trading/ops runs, deployment, debugging, and data/report generation.
- Added bounded repair/retry for invalid Agentlas Surface manifests: the desktop now re-prompts for a corrected manifest and re-validates before accepting it.
- Added Hephaestus Network as a default MCP plugin and added request-aware MCP auto-selection for Claude Code/Codex runs.
- Added GPT-5.5 Codex/GPT-5.5 model options.

### Changed

- Scheduled automations now receive the same Stormbreaker Loop prompt as chat runs, so recurring jobs are prompted to resume from evidence, verify state where tools allow it, act, and record changes. This does not by itself verify external account actions such as Instagram posting.
- Scheduled automations now reuse one hidden durable chat session per automation instead of starting each run from an empty background chat.
- Removed the Settings Stormbreaker toggle; the compatibility IPC now reports/enforces enabled state.
- Corrected plugin wording so credentialless catalog entries can be auto-enabled, while credential-gated tools remain candidates until vault values exist.
- Removed the first-draft automation loop note from the automation page in favor of the broader Stormbreaker loop model.
