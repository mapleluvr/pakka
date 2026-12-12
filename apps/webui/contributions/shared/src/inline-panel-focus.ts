import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

const FOCUSABLE_SELECTOR =
	'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex="-1"])';

export function isFocusableControl(el: Element | null | undefined): el is HTMLElement {
	if (!(el instanceof HTMLElement)) return false;
	if (!el.isConnected || el === document.body || el === document.documentElement) return false;
	if (el.getClientRects().length === 0) return false;
	if ("disabled" in el && Boolean((el as HTMLButtonElement).disabled)) return false;
	if (el.closest("[inert], [hidden]")) return false;
	const view = el.ownerDocument.defaultView;
	if (view && view.getComputedStyle(el).visibility === "hidden") return false;
	return true;
}

export function findNearestSurvivingControl(
	trigger: HTMLElement | null,
	row: HTMLElement | null,
	fallback: HTMLElement | null,
): HTMLElement | null {
	if (isFocusableControl(trigger)) return trigger;
	if (row && row.isConnected) {
		for (const control of row.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)) {
			if (isFocusableControl(control)) return control;
		}
	}
	if (isFocusableControl(fallback)) return fallback;
	return null;
}

export interface UseInlinePanelFocusOptions {
	/** Whether the inline panel is currently open/mounted. */
	open: boolean;
	/** Ref to the inline panel container (should have `tabIndex={-1}` as fallback focus target). */
	panelRef: RefObject<HTMLElement | null>;
	/** Optional ref to a specific initial focus target inside the panel (e.g. a textarea or heading). */
	initialFocusRef?: RefObject<HTMLElement | null>;
	/** Fallback element (such as the list heading with `tabIndex={-1}`) when the row/trigger is gone. */
	fallbackRef: RefObject<HTMLElement | null>;
	/** Optional explicit trigger ref; defaults to `document.activeElement` at open time. */
	triggerRef?: RefObject<HTMLElement | null>;
	/** Optional key that changes when switching directly from one inline target to another while open. */
	targetKey?: string | null;
}

/**
 * Moves focus into a newly mounted inline editor or confirmation panel and restores focus
 * to the originating trigger, nearest surviving row control, or section heading on close/unmount.
 */
export function useInlinePanelFocus({
	open,
	panelRef,
	initialFocusRef,
	fallbackRef,
	triggerRef,
	targetKey = null,
}: UseInlinePanelFocusOptions) {
	const capturedTriggerRef = useRef<HTMLElement | null>(null);
	const capturedRowRef = useRef<HTMLElement | null>(null);
	const wasOpenRef = useRef(false);
	const lastKeyRef = useRef<string | null>(null);

	const restore = () => {
		const trigger = capturedTriggerRef.current;
		const row = capturedRowRef.current;
		const fallback = fallbackRef.current;
		const apply = () => {
			const target = findNearestSurvivingControl(trigger, row, fallback);
			if (target) {
				target.focus({ preventScroll: true });
				return document.activeElement === target;
			}
			return false;
		};
		// Wait a frame so disabled states or DOM removals from the same commit settle before focusing.
		requestAnimationFrame(() => {
			if (!isFocusableControl(document.activeElement)) {
				apply();
			}
		});
		if (!isFocusableControl(document.activeElement)) {
			apply();
		}
	};

	useLayoutEffect(() => {
		const opening = open && (!wasOpenRef.current || targetKey !== lastKeyRef.current);
		if (opening) {
			if (!wasOpenRef.current) {
				const explicit = triggerRef?.current ?? null;
				const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
				const source =
					explicit ??
					(active && active !== document.body && active !== document.documentElement ? active : null);
				capturedTriggerRef.current = source;
				capturedRowRef.current = source?.closest("article") ?? null;
			}
			const initial = initialFocusRef?.current ?? panelRef.current;
			if (initial && isFocusableControl(initial)) {
				initial.focus({ preventScroll: true });
			} else if (panelRef.current?.isConnected) {
				panelRef.current.focus({ preventScroll: true });
			}
		} else if (!open && wasOpenRef.current) {
			const active = document.activeElement;
			const shouldRestore =
				!active ||
				active === document.body ||
				active === document.documentElement ||
				Boolean(panelRef.current?.contains(active));
			if (shouldRestore) restore();
			capturedTriggerRef.current = null;
			capturedRowRef.current = null;
		}
		wasOpenRef.current = open;
		lastKeyRef.current = targetKey;
	}, [open, targetKey, panelRef, initialFocusRef, fallbackRef, triggerRef]);

	useEffect(() => {
		return () => {
			if (wasOpenRef.current) {
				restore();
				capturedTriggerRef.current = null;
				capturedRowRef.current = null;
			}
		};
	}, []);
}
