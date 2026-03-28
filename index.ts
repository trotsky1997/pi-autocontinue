import type { ExtensionAPI, ExtensionContext } from "@mariozechner/pi-coding-agent";
import { matchesKey } from "@mariozechner/pi-tui";

const STATE_ENTRY = "autocontinue-state";
const STATUS_ID = "autocontinue-status";
const DEFAULT_REPLY = "continue";
const WAIT_MS = 10_000;

interface PersistedState {
	enabled?: boolean;
	reply?: string;
	autoReply?: string;
}

interface CustomStateEntry {
	type: string;
	customType?: string;
	data?: PersistedState;
}

export default function autoContinueExtension(pi: ExtensionAPI): void {
	let enabled = false;
	let autoReply = DEFAULT_REPLY;
	let countdownDeadline: number | null = null;
	let countdownTimer: ReturnType<typeof setTimeout> | undefined;
	let countdownTicker: ReturnType<typeof setInterval> | undefined;
	let countdownRunId = 0;
	let lastCtx: ExtensionContext | null = null;
	let removeTerminalInputListener: (() => void) | undefined;

	function normalizeReply(value: string): string {
		const trimmed = value.trim();
		return trimmed.length > 0 ? trimmed : DEFAULT_REPLY;
	}

	function previewReply(value: string): string {
		const singleLine = value.replace(/\s+/g, " ").trim();
		if (singleLine.length <= 40) return singleLine;
		return `${singleLine.slice(0, 37)}...`;
	}

	function getRemainingSeconds(): number | null {
		if (countdownDeadline === null) return null;
		return Math.max(0, Math.ceil((countdownDeadline - Date.now()) / 1000));
	}

	function clearCountdownTimers(): void {
		if (countdownTimer) clearTimeout(countdownTimer);
		if (countdownTicker) clearInterval(countdownTicker);
		countdownTimer = undefined;
		countdownTicker = undefined;
		countdownDeadline = null;
	}

	function updateUi(ctx: ExtensionContext): void {
		lastCtx = ctx;
		if (!ctx.hasUI) return;
		const theme = ctx.ui.theme;
		let label = "AutoContinue:off";
		let tone: "success" | "muted" | "warning" = "muted";

		if (enabled) {
			const remainingSeconds = getRemainingSeconds();
			if (remainingSeconds !== null) {
				label = `AutoContinue:${remainingSeconds}s`;
				tone = "warning";
			} else {
				label = "AutoContinue:on";
				tone = "success";
			}
		}

		ctx.ui.setStatus(STATUS_ID, theme.fg(tone, label));
	}

	function invalidateCountdown(): void {
		countdownRunId += 1;
		clearCountdownTimers();
	}

	function cancelCountdown(ctx?: ExtensionContext): void {
		invalidateCountdown();
		if (ctx) updateUi(ctx);
		else if (lastCtx) updateUi(lastCtx);
	}

	function stopAutoContinue(ctx: ExtensionContext, message = "AutoContinue stopped."): void {
		enabled = false;
		cancelCountdown(ctx);
		persistState();
		ctx.ui.notify(message, "info");
	}

	function installTerminalInputListener(ctx: ExtensionContext): void {
		removeTerminalInputListener?.();
		removeTerminalInputListener = ctx.ui.onTerminalInput((data) => {
			const currentCtx = lastCtx ?? ctx;
			if (!enabled || countdownDeadline === null) return undefined;

			if (matchesKey(data, "escape")) {
				stopAutoContinue(currentCtx, "Esc pressed. AutoContinue is now off.");
				return { consume: true };
			}

			cancelCountdown(currentCtx);
			currentCtx.ui.notify("AutoContinue interrupted for this turn.", "info");
			return undefined;
		});
	}

	function persistState(): void {
		pi.appendEntry<PersistedState>(STATE_ENTRY, { enabled, reply: autoReply, autoReply });
	}

	function restoreState(ctx: ExtensionContext): void {
		invalidateCountdown();
		enabled = false;
		autoReply = DEFAULT_REPLY;

		for (const entry of ctx.sessionManager.getBranch()) {
			const stateEntry = entry as CustomStateEntry;
			if (stateEntry.type !== "custom" || stateEntry.customType !== STATE_ENTRY) continue;
			if (typeof stateEntry.data?.enabled === "boolean") enabled = stateEntry.data.enabled;
			if (typeof stateEntry.data?.reply === "string") autoReply = normalizeReply(stateEntry.data.reply);
			if (typeof stateEntry.data?.autoReply === "string") autoReply = normalizeReply(stateEntry.data.autoReply);
		}

		updateUi(ctx);
	}

	async function sendAutoReply(runId: number): Promise<void> {
		if (runId !== countdownRunId) return;

		clearCountdownTimers();

		const ctx = lastCtx;
		if (!ctx || !enabled) return;
		if (!ctx.isIdle() || ctx.hasPendingMessages()) {
			updateUi(ctx);
			return;
		}

		updateUi(ctx);
		pi.sendUserMessage(autoReply);
	}

	function scheduleCountdown(ctx: ExtensionContext): void {
		lastCtx = ctx;
		invalidateCountdown();

		if (!enabled || !ctx.isIdle() || ctx.hasPendingMessages()) {
			updateUi(ctx);
			return;
		}

		const runId = countdownRunId;
		countdownDeadline = Date.now() + WAIT_MS;
		updateUi(ctx);
		ctx.ui.notify(
			`AutoContinue in ${Math.ceil(WAIT_MS / 1000)}s. Press any key to interrupt this turn. Press Esc to turn it off.`,
			"info",
		);

		countdownTicker = setInterval(() => {
			if (runId !== countdownRunId) return;
			const currentCtx = lastCtx ?? ctx;
			if (!enabled || countdownDeadline === null) return;
			if (Date.now() >= countdownDeadline) return;
			updateUi(currentCtx);
		}, 250);

		countdownTimer = setTimeout(() => {
			void sendAutoReply(runId);
		}, WAIT_MS);
	}

	pi.registerCommand("autocontinue", {
		description: "Enable AutoContinue with an optional reply string",
		handler: async (args, ctx) => {
			lastCtx = ctx;
			enabled = true;
			autoReply = normalizeReply(args);
			cancelCountdown(ctx);
			persistState();
			ctx.ui.notify(`AutoContinue enabled. Reply: \"${previewReply(autoReply)}\"`, "info");
		},
	});

	pi.registerCommand("autocontinue-stop", {
		description: "Stop AutoContinue",
		handler: async (_args, ctx) => {
			lastCtx = ctx;
			stopAutoContinue(ctx);
		},
	});

	pi.registerCommand("autocontinue-status", {
		description: "Show the current AutoContinue status",
		handler: async (_args, ctx) => {
			lastCtx = ctx;
			updateUi(ctx);
			if (!enabled) {
				ctx.ui.notify("AutoContinue is off.", "info");
				return;
			}

			if (countdownDeadline !== null) {
				const remainingSeconds = getRemainingSeconds() ?? 0;
				ctx.ui.notify(
					`AutoContinue is on. Sending \"${previewReply(autoReply)}\" in ${remainingSeconds}s unless interrupted by a keypress.`,
					"info",
				);
				return;
			}

			ctx.ui.notify(
				`AutoContinue is on. Reply: \"${previewReply(autoReply)}\". Countdown starts after the next completed agent reply.`,
				"info",
			);
		},
	});

	pi.on("input", async (event, ctx) => {
		lastCtx = ctx;
		if (!enabled || event.source === "extension") return { action: "continue" as const };

		const hadActiveCountdown = countdownDeadline !== null;
		if (hadActiveCountdown) {
			cancelCountdown(ctx);
			ctx.ui.notify("AutoContinue interrupted for this turn.", "info");
		}

		return { action: "continue" as const };
	});

	pi.on("agent_start", async (_event, ctx) => {
		cancelCountdown(ctx);
	});

	pi.on("agent_end", async (event, ctx) => {
		lastCtx = ctx;
		const hasAssistantMessage = event.messages.some((message: { role?: string }) => message.role === "assistant");
		if (!hasAssistantMessage) {
			updateUi(ctx);
			return;
		}

		scheduleCountdown(ctx);
	});

	pi.on("session_start", async (_event, ctx) => {
		installTerminalInputListener(ctx);
		restoreState(ctx);
	});

	pi.on("session_switch", async (_event, ctx) => {
		installTerminalInputListener(ctx);
		restoreState(ctx);
	});

	pi.on("session_tree", async (_event, ctx) => {
		installTerminalInputListener(ctx);
		restoreState(ctx);
	});

	pi.on("session_shutdown", async () => {
		removeTerminalInputListener?.();
		removeTerminalInputListener = undefined;
		invalidateCountdown();
	});
}
