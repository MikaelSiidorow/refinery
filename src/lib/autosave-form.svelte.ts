import { toast } from 'svelte-sonner';

export function createAutosaveForm<T extends Record<string, unknown>, S = unknown>(options: {
	source: () => S | undefined;
	key: () => string | undefined;
	initialize: (source: S) => T;
	normalize: (source: S) => T;
	onSave: (values: T) => Promise<void>;
	debounceMs?: number;
	defaultValues?: T;
}) {
	const values = $state<T>((options.defaultValues || {}) as T);
	let lastKey = $state<string | undefined>(undefined);
	let initialValues = $state<string>();
	let saveStatus = $state<'idle' | 'saving' | 'saved'>('idle');
	let isSaving = $state(false);
	// A server rejection or another tab changing the source must not resubmit
	// an unchanged draft. Only a new edit or an explicit save can retry it.
	let lastAttempt: string | undefined;
	let debounceTimeout: ReturnType<typeof setTimeout> | null = null;
	let savedIndicatorTimeout: ReturnType<typeof setTimeout> | null = null;

	const debounceMs = options.debounceMs ?? 200;

	$effect(() => {
		const source = options.source();
		const currentKey = options.key();

		if (source && currentKey && currentKey !== lastKey) {
			const initialized = options.initialize(source);
			for (const key in initialized) {
				values[key] = initialized[key];
			}
			lastAttempt = JSON.stringify(initialized);
			initialValues = lastAttempt;
			lastKey = currentKey;
		}
	});

	$effect(() => {
		const source = options.source();
		if (debounceTimeout) clearTimeout(debounceTimeout);
		if (!source || !lastKey || isSaving) return;

		const normalized = options.normalize(source);

		const hasChanges = Object.keys(values).some((key) => {
			const val = values[key];
			const norm = normalized[key];
			if (Array.isArray(val) && Array.isArray(norm)) {
				// oxlint-disable-next-line typescript/require-array-sort-compare -- Match the editor’s code-unit ordering.
				return JSON.stringify(val.toSorted()) !== JSON.stringify(norm.toSorted());
			}
			return val !== norm;
		});

		if (!hasChanges || JSON.stringify(values) === lastAttempt) return;

		debounceTimeout = setTimeout(() => {
			void save();
		}, debounceMs);
	});

	async function save() {
		if (!lastKey || lastKey !== options.key() || !options.source()) return;
		if (debounceTimeout) clearTimeout(debounceTimeout);
		lastAttempt = JSON.stringify(values);
		isSaving = true;
		saveStatus = 'saving';

		try {
			await options.onSave(values);

			saveStatus = 'saved';
			if (savedIndicatorTimeout) clearTimeout(savedIndicatorTimeout);
			savedIndicatorTimeout = setTimeout(() => {
				saveStatus = 'idle';
			}, 2000);
		} catch {
			toast.error('Could not save your changes. Copy your edits before leaving this page.');
			saveStatus = 'idle';
		} finally {
			isSaving = false;
		}
	}

	return {
		values,
		get editedKey() {
			return JSON.stringify(values) !== initialValues ? lastKey : undefined;
		},
		get status() {
			return saveStatus;
		},
		save
	};
}
