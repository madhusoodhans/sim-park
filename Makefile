# Handy targets. No GPU needed for any of them.
.PHONY: ui check lint test lock dist clean-dist
ui:            ## build the UI into web/
	cd ui && npm ci --no-audit --no-fund && npm run build
check:         ## python compile + UI type-check
	python3 -m compileall -q town meter telemetry scripts calib router ui/serve.py
	cd ui && npx tsc --noEmit
lint:          ## ShellCheck on every shell script, and no secrets in git
	shellcheck -x -S warning $$(git ls-files '*.sh') router/shim/docker .githooks/pre-commit
	scripts/check_tracked.sh
test:          ## the test suite (ARGS="-m slow" for the long ones)
	$(or $(PY),.venv/bin/python) -m pytest -q $(ARGS)
lock:          ## lock files from requirements*.txt; keeps the present versions where it can (ARGS=--upgrade moves them)
	for n in "" -dev -sr; do uv pip compile -q --universal --python-version 3.11 --generate-hashes --no-annotate $(ARGS) --custom-compile-command "make lock" requirements$$n.txt -o requirements$$n.lock || exit 1; done
dist:          ## clean release tarball in dist/ (rebuilds the UI first)
	scripts/package.sh --build-ui
clean-dist:
	rm -rf dist
