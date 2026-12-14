"""Plain-assert test runner (pytest is not installed in the offline sandbox image).
Usage: python run_tests.py <dir containing solution.py and test_x.py>. Runs every test_* function."""
import sys, importlib.util, os, traceback
d=sys.argv[1]; sys.path.insert(0,d); os.chdir(d)
fails=0; n=0
for fn in sorted(os.listdir(d)):
    if fn.startswith("test_") and fn.endswith(".py"):
        spec=importlib.util.spec_from_file_location(fn[:-3],os.path.join(d,fn)); m=importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
        for k,v in vars(m).items():
            if k.startswith("test_") and callable(v):
                n+=1
                try: v()
                except Exception: fails+=1; traceback.print_exc()
print(f"{n} tests, {fails} failed"); sys.exit(1 if fails else 0)
