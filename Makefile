# Handy targets. No GPU needed for any of them.
.PHONY: ui check lint dist clean-dist
ui:            ## build the UI into web/
	cd ui && npm ci --no-audit --no-fund && npm run build
check:         ## python compile + UI type-check
	python3 -m compileall -q town meter telemetry scripts calib router ui/serve.py
	cd ui && npx tsc --noEmit
lint:          ## shell syntax of the scripts
	@for f in install.sh up.sh down.sh deploy/*.sh router/up.sh town/up.sh ui/run.sh scripts/*.sh; do bash -n $$f || exit 1; done; echo "shell syntax ok"
dist:          ## clean release tarball in dist/ (rebuilds the UI first)
	scripts/package.sh --build-ui
clean-dist:
	rm -rf dist
