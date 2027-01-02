#!/usr/bin/env python3
"""Say where the app's CPU goes on its hot paths, from a booted simulator.

usage: profile-app.py run --udid UDID --xctestrun FILE --out DIR
       profile-app.py compare --udid UDID --builds DIR --out DIR [--rounds N]
       profile-app.py report SAMPLE.txt [--seconds N] [--cpu SECONDS] [--steps N]

run drives AIDRUITests/ProfileTests and, while a test pages, samples the app's
process with macOS `sample` (every thread, every millisecond). Then it launches
the app with `simctl`, outside XCTest, and reads its CPU time as it starts.

DIR gets <name>.sample.txt (the full symbolicated call graph), <name>.md (the
heaviest parts of it) and profile.md (all of them, for the step summary).

compare pages Feed on several builds of the app, on one simulator, in turns.
--builds holds one folder of test products for each build, sorted by name, and
<folder>.txt with its name. Each build is read against the one before it and the
first one, round by round, so a slow minute of the Mac hits them alike.

`sample` counts a thread whether it runs or waits, so samples whose top frame
is a wait call are left out. A sample takes longer than its millisecond, so the
time of one is the sampled seconds over the samples of the main thread. The CPU
seconds come from `ps` over the same seconds, as a check: busy samples far above
them mean threads were queueing for a core.
"""
import argparse
import functools
import json
import pathlib
import re
import shutil
import statistics
import subprocess
import sys
import threading
import time

BUNDLE = "oneni.aidr.app"
SHARED = pathlib.Path("/tmp/aidr-profile")
SECONDS = 20
LAUNCH_SECONDS = 8

# The top frame of a thread that is waiting, not running.
WAITS = re.compile(
    r"^_*(mach_msg2?_trap|mach_msg_overwrite_trap|psynch_\w+|workq_kernreturn|kevent(_id|_qos)?|ulock_wait2?"
    r"|semaphore_(timed)?wait\w*_trap|semwait_signal\w*|select\w*|poll\w*|sigsuspend\w*|recvfrom\w*|recvmsg\w*"
    r"|accept\w*|p?read(_nocancel)?|fcntl|wait4\w*|swtch_pri|thread_switch)$")

# Everything runs under `main`, so the entry points say nothing.
ENTRY = r"^(?!(main|start|start_sim|__debug_main_executable_dylib_entry_point|static AIDRApp\.\$main\(\)) )"
OURS = ENTRY + r".*\(in (AIDR|AIDR\.debug\.dylib|AIDRKit)\)"

HARNESS = "Accessibility and XCTest"

# Inclusive shares. One sample can count in several rows, so they do not add up to 100.
PARTS = [
    (HARNESS,
     r"XCT|AXRuntime|UIAccessibility|AccessibilityUtilities|libAccessibility|[Aa]ccessibility|_AX|AXX?MIG"),
    ("This app's code, with all it calls", OURS),
    ("SwiftUI layout", r"LayoutEngine|LayoutComputer|sizeThatFits|placeSubviews|explicitAlignment|lengthThatFits"),
    ("ViewThatFits", r"ViewThatFits|SizeFitting"),
    ("Lazy stack", r"[Ll]azy(Stack|VStack|Layout|Subview)|PlacementContext"),
    ("Text", r"CoreText|TextLayoutManager|NSLayoutManager|NSStringDraw|NSAttributedString|ResolvedStyledText|TextRenderer"
             r"|UIFoundation|CTLine|CTFont"),
    ("Draw into a bitmap (text, symbols, gradients)", r"CGContext|CoreGraphics|RenderBox|drawLayer|CABackingStore"),
    ("Glass and materials", r"[Gg]lass|[Mm]aterial|UIVisualEffect|CABackdrop"),
    ("Context menus and gestures", r"ContextMenu|[Gg]esture"),
    ("Dark and light switch (traits)", r"[Tt]raitCollection|TraitChange|overrideUserInterfaceStyle"),
    ("SwiftUI display list to layers", r"DisplayList"),
    ("Core Animation commit", r"CA::Transaction::commit|CA::Context::commit|CA::Layer::"),
    ("Picture copied for the GPU", r"CA::Render::(copy_image|create_image|prepare_image)|CA::Render::Image"),
    ("Picture decode", r"ImageIO|AppleJPEG|CGImageSource|WebP|libwebp|PNGRead"),
    ("JSON", r"JSONDecoder|JSONSerialization|JSONScanner|JSONMap"),
    ("WebKit", r"WebKit|WebCore|JavaScriptCore"),
    ("Dynamic linker", ENTRY + r".*\(in (dyld|dyld_sim|libdyld\.dylib)\)"),
]

LINE = re.compile(r"^(?P<lead>[\s+!:|]*)(?P<count>\d+)\s+(?P<text>\S.*)$")
TAIL = re.compile(r"\s+(\+ \d[\d,.]*\s*)?\[0x[0-9a-f,.x]+\].*$|\s+load address .*$")
LIBRARY = re.compile(r"\(in ([^)]+)\)")
RULES = [(name, re.compile(pattern)) for name, pattern in PARTS]
MINE = re.compile(OURS)


class Node:
    def __init__(self, text, count):
        self.text = text
        self.count = count
        self.children = []
        self.busy = 0


def parse(text):
    """The call graph of a `sample` report: one Node per thread."""
    threads, stack, inside = [], [], False
    for line in text.splitlines():
        if line.startswith("Call graph:"):
            inside = True
            continue
        if not inside:
            continue
        if line.startswith("Total number in stack") or line.startswith("Sort by top of stack"):
            break
        found = LINE.match(line)
        if not found:
            continue
        depth = len(found["lead"])
        label = found["text"] if found["text"].startswith("Thread_") else TAIL.sub("", found["text"]).strip()
        node = Node(label, int(found["count"]))
        while stack and stack[-1][0] >= depth:
            stack.pop()
        (stack[-1][1].children if stack else threads).append(node)
        stack.append((depth, node))
    for thread in threads:
        mark(thread)
    return threads


def symbol(node):
    return node.text.split("  (in ")[0].strip()


def mark(node):
    """Fill `busy`: the samples under this frame whose top frame is not a wait."""
    own = max(0, node.count - sum(c.count for c in node.children))
    node.busy = (0 if WAITS.match(symbol(node)) else own) + sum(mark(c) for c in node.children)
    node.own = 0 if WAITS.match(symbol(node)) else own
    return node.busy


def without_harness(node):
    """Drop what runs for XCTest from `busy`, and say how many samples that was."""
    if HARNESS in parts(node.text):
        dropped, node.busy, node.own, node.children = node.busy, 0, 0, []
        return dropped
    dropped = sum(without_harness(c) for c in node.children)
    node.busy -= dropped
    return dropped


@functools.lru_cache(maxsize=None)
def parts(frame):
    """The rows of PARTS this frame belongs to. A generic argument only names a type: `<… GlassEffect …>` is no glass."""
    kept, depth = [], 0
    for char in frame.replace("->", "  "):
        depth += char == "<"
        if depth == 0:
            kept.append(char)
        depth = max(0, depth - (char == ">"))
    bare = "".join(kept)
    library = LIBRARY.search(frame)
    if library and not LIBRARY.search(bare):
        bare += f"  (in {library[1]})"
    if bare.startswith("outlined "):
        bare = f"outlined  (in {library[1] if library else '?'})"
    return frozenset(name for name, rule in RULES if rule.search(bare))


def walk(node, path=()):
    """Every busy top frame as (path of frames, samples)."""
    path = path + (node.text,)
    if node.own:
        yield path, node.own
    for child in node.children:
        if child.busy:
            yield from walk(child, path)


def is_main(thread):
    return "Main Thread" in thread.text or "com.apple.main-thread" in thread.text


def short(text, width=150):
    return text if len(text) <= width else text[: width - 1] + "…"


def tree(node, total, floor, depth=0, out=None):
    """The call graph with only the frames over `floor`. A run of frames with one heavy child prints as its last."""
    out = [] if out is None else out
    heavy = [c for c in node.children if c.busy >= floor]
    follows = len(heavy) == 1 and heavy[0].busy >= 0.97 * node.busy
    if not follows or MINE.search(node.text):
        out.append(f"{'  ' * depth}{100 * node.busy / total:5.1f}% {short(node.text)}")
        depth += 1
    for child in sorted(heavy, key=lambda c: -c.busy):
        if len(out) >= 400:
            break
        tree(child, total, floor, depth, out)
    return out


def table(rows, head):
    return [f"| {' | '.join(head)} |", f"|{'---|' * len(head)}"] + [f"| {' | '.join(r)} |" for r in rows]


def cell(text):
    return "`" + short(text, 130).replace("|", "¦").replace("`", "'") + "`"


def report(text, title, seconds, cpu=None, steps=None):
    threads = parse(text)
    harness = sum(without_harness(t) for t in threads)
    leaves = [(path, count) for thread in threads for path, count in walk(thread)]
    total = sum(count for _, count in leaves)
    if not total:
        return [f"### {title}", "", "No busy samples. Read the `.sample.txt` file."]
    main = sum(t.busy for t in threads if is_main(t))
    # Lines can merge several other threads, so only the main thread says how many samples were taken.
    taken = next((t.count for t in threads if is_main(t)), max(t.count for t in threads))
    period = 1000 * seconds / taken
    lines = [f"### {title}", ""]
    facts = [f"{taken} samples in {seconds} s, {period:.2f} ms each",
             f"busy {(total + harness) * period:.0f} ms, of which accessibility and XCTest"
             f" {harness * period:.0f} ms ({100 * harness / (total + harness):.0f}%)",
             f"the rest {total * period:.0f} ms (main thread {main * period:.0f}, other threads {(total - main) * period:.0f})"]
    if cpu is not None:
        facts.append(f"CPU time from ps {cpu:.2f} s")
    if steps:
        facts.append(f"{steps} swipes")
        if cpu is not None:
            facts.append(f"**{1000 * cpu / steps:.0f} ms of CPU a swipe**")
        facts.append(f"**{total * period / steps:.0f} ms a swipe without XCTest**, main thread {main * period / steps:.0f} ms")
    lines += ["; ".join(facts) + ".", "", "Everything below leaves accessibility and XCTest out: a reader without VoiceOver does not pay for them."
              " Shares are of the rest. A sample can be in more than one row.", ""]

    def each(count):
        return f"{count * period / (steps or 1):.1f} ms"

    unit = "A swipe" if steps else "Time"
    hits, inclusive, own, libraries = {}, {}, {}, {}
    for path, count in leaves:
        for name in frozenset().union(*(parts(frame) for frame in path)):
            hits[name] = hits.get(name, 0) + count
        for frame in {f for f in path if MINE.search(f)}:
            inclusive[frame] = inclusive.get(frame, 0) + count
        own[path[-1]] = own.get(path[-1], 0) + count
        library = LIBRARY.search(path[-1])
        library = library[1] if library else "unknown"
        libraries[library] = libraries.get(library, 0) + count

    def top(counts, size):
        best = sorted(counts.items(), key=lambda kv: -kv[1])[:size]
        return [[cell(frame), f"{100 * n / total:.1f}%", each(n)] for frame, n in best]

    lines += table([[name] + row[1:] for name, row in zip(sorted(hits, key=lambda k: -hits[k]), top(hits, len(hits)))],
                   ["Part", "Share", unit])
    lines += ["", "#### Library at the top of the stack (these add up)", ""]
    lines += table(top(libraries, 20), ["Library", "Share", unit])
    lines += ["", "#### This app's frames, with all they call", ""]
    lines += table(top(inclusive, 40), ["Frame", "Share", unit])
    lines += ["", "#### Top of stack", ""]
    lines += table(top(own, 40), ["Frame", "Share", unit])
    lines += ["", "#### Call graph, frames over 1%", "", "```"]
    for thread in sorted(threads, key=lambda t: -t.busy):
        if thread.busy >= total * 0.01:
            lines += tree(thread, total, total * 0.01)
    lines += ["```", ""]
    return lines


# MARK: On the Mac


def newest_pid(process="AIDR"):
    found = subprocess.run(["pgrep", "-nx", process], capture_output=True, text=True).stdout.split()
    return int(found[0]) if found else None


def cpu_seconds(pid):
    """User and system time of the process so far, or None once it is gone."""
    out = subprocess.run(["ps", "-o", "time=", "-p", str(pid)], capture_output=True, text=True).stdout.strip()
    if not out:
        return None
    days, _, clock = out.rpartition("-")
    seconds = 0.0
    for part in clock.split(":"):
        seconds = seconds * 60 + float(part)
    return seconds + 86400 * int(days or 0)


class Curve(threading.Thread):
    """Reads a process's CPU time every `every` seconds."""

    def __init__(self, pid, every=0.05):
        super().__init__(daemon=True)
        self.pid, self.every, self.points, self.done = pid, every, [], threading.Event()

    def run(self):
        while not self.done.is_set():
            at, used = time.time(), cpu_seconds(self.pid)
            if used is None:
                return
            self.points.append((at, used))
            self.done.wait(self.every)

    def stop(self):
        self.done.set()
        self.join()

    def at(self, moment):
        before = [used for at, used in self.points if at <= moment]
        return before[-1] if before else (self.points[0][1] if self.points else 0.0)


def sample(pid, seconds, path):
    """Sample the process. Returns when sampling began and ended; working out the symbols takes longer."""
    asked = time.time()
    tool = subprocess.Popen(["sudo", "-n", "sample", str(pid), str(seconds), "1", "-mayDie", "-file", str(path)],
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    said, seen = [], {}
    for line in tool.stdout:
        said.append(line.strip())
        for word in ("Sampling process", "Sampling completed"):
            if word in line:
                seen.setdefault(word, time.time())
    if tool.wait() != 0:
        raise OSError(f"sample failed: {' '.join(said)[:300]}")
    subprocess.run(["sudo", "-n", "chmod", "a+r", str(path)], check=False)
    began, ended = seen.get("Sampling process", asked), seen.get("Sampling completed", asked + seconds)
    # Lines that came through a full buffer all arrive at the end.
    return (began, ended) if 0.8 * seconds < ended - began < 1.5 * seconds else (asked, asked + seconds)


def read_sample(path):
    text = path.read_text(errors="replace")
    plain = subprocess.run(["xcrun", "swift-demangle", "--simplified"], input=text, capture_output=True, text=True)
    return plain.stdout if plain.returncode == 0 and plain.stdout else text


def profile_paging(name, title, process, out):
    pid = newest_pid(process)
    if pid is None:
        (SHARED / f"{name}.stop").touch()
        return [f"### {title}", "", "The app was not running."]
    curve = Curve(pid, every=0.1)
    curve.start()
    raw = out / f"{name}.sample.txt"
    # The test goes on paging until it sees the stop file, whatever happens here.
    try:
        began, ended = sample(pid, SECONDS, raw)
    finally:
        (SHARED / f"{name}.stop").touch()
        curve.stop()
    swipes = [tuple(map(float, line.split())) for line in (SHARED / f"{name}.swipes").read_text().splitlines()]
    steps = sum(1 for start, end in swipes if start >= began and end <= ended)
    return report(read_sample(raw), title, SECONDS, curve.at(ended) - curve.at(began), steps)


def launch(udid):
    """Start the app on Feed, outside XCTest. Returns (time of the request, pid)."""
    subprocess.run(["xcrun", "simctl", "terminate", udid, BUNDLE], capture_output=True)
    time.sleep(2)
    began = time.time()
    child = subprocess.Popen(
        ["xcrun", "simctl", "launch", udid, BUNDLE, "-AppleLanguages", "(en)", "-AppleLocale", "en_US",
         "-aidr.prefs", "<7b7d>"],
        stdout=subprocess.DEVNULL)
    pid = None
    while pid is None and time.time() - began < 30:
        pid = newest_pid()
        if pid is None:
            time.sleep(0.01)
    return began, pid, child


def profile_launch(udid, out):
    lines = ["### Launch on Feed, outside XCTest", "",
             "Seconds from the `simctl launch` request. Quiet means the first half second with under 10% of a core.", ""]
    rows, marks = [], (0.5, 1, 2, 3, 5, LAUNCH_SECONDS)
    for _ in range(5):
        began, pid, child = launch(udid)
        if pid is None:
            rows.append(["never started"] + [""] * (len(marks) + 1))
            continue
        seen = time.time() - began
        curve = Curve(pid)
        curve.start()
        time.sleep(max(0, began + LAUNCH_SECONDS - time.time()))
        curve.stop()
        child.wait(timeout=30)
        quiet = next((at for at, used in curve.points if used > 0.1 and curve.at(at + 0.5) - used < 0.05
                      and at + 0.5 <= curve.points[-1][0]), None)
        rows.append([f"{seen:.2f}", f"{quiet - began:.2f}" if quiet else "not in time"]
                    + [f"{curve.at(began + m):.2f}" for m in marks])
    lines += table(rows, ["Process seen", "Quiet"] + [f"CPU by {m} s" for m in marks])

    began, pid, child = launch(udid)
    if pid is not None:
        raw = out / "launch.sample.txt"
        sample(pid, 5, raw)
        child.wait(timeout=30)
        lines += [""] + report(read_sample(raw), "Launch, first 5 seconds", 5)
    return lines


def floor_lines():
    path = SHARED / "launch-floor"
    if not path.exists():
        return []
    times = {}
    for line in path.read_text().splitlines():
        name, seconds = line.split()
        times.setdefault(name, []).append(float(seconds))
    rows = [[name, f"{statistics.median(v):.2f}", ", ".join(f"{s:.2f}" for s in v)] for name, v in times.items()]
    return ["### `launch()` in XCTest: AI;DR against Settings", "",
            "What Settings costs is the simulator and XCTest.", ""] + table(rows, ["App", "Median s", "Each"]) + [""]


def run(udid, xctestrun, out):
    out.mkdir(parents=True, exist_ok=True)
    shutil.rmtree(SHARED, ignore_errors=True)
    SHARED.mkdir()
    sections, failed = [], []
    with open(out / "profile-tests.log", "w") as log:
        tests = subprocess.Popen(
            ["xcodebuild", "test-without-building", "-xctestrun", xctestrun, "-destination", f"id={udid}",
             "-only-testing:AIDRUITests/ProfileTests", "-quiet"],
            stdout=log, stderr=subprocess.STDOUT)
        waiting = {
            "feed": ("Feed paging", "AIDR"),
            "settings": ("The same swipes in the Settings app (the floor)", "Preferences"),
            "story": ("Story pager", "AIDR"),
        }
        while waiting and tests.poll() is None:
            for name in [n for n in waiting if (SHARED / f"{n}.start").exists()]:
                title, process = waiting.pop(name)
                try:
                    sections.append((name, profile_paging(name, title, process, out)))
                except (OSError, subprocess.SubprocessError, ValueError) as err:
                    failed.append(f"{title}: {err}")
            time.sleep(0.1)
        failed += [f"{title}: the test never got to its swipes" for title, _ in waiting.values()]
        if tests.wait() != 0:
            failed.append("ProfileTests failed: read profile-tests.log")
    try:
        # Keeps the data the tests left, so this is a warm launch.
        subprocess.run(["xcrun", "simctl", "install", udid, str(next(pathlib.Path(xctestrun).parent.glob("*/AIDR.app")))],
                       check=True)
        sections.append(("launch", floor_lines() + profile_launch(udid, out)))
    except (OSError, subprocess.SubprocessError, ValueError, StopIteration) as err:
        failed.append(f"launch: {err}")
    for name, lines in sections:
        (out / f"{name}.md").write_text("\n".join(lines) + "\n")
    everything = ["## Where the app's CPU goes (Debug build, simulator)", ""]
    everything += [f"- {line}" for line in failed] + [""]
    for _, lines in sections:
        everything += lines + [""]
    (out / "profile.md").write_text("\n".join(everything) + "\n")
    for line in failed:
        print(f"::warning title=iOS profile::{line}")
    return 1 if failed else 0


# MARK: Builds against each other

VISITS = pathlib.Path("/tmp/aidr-compare")
VISIT_SECONDS = 300


def visit(udid, products, log, shots=None, raw=None):
    """One run of CompareTests on this build. Returns what it cost; with `raw`, samples it instead of timing it."""
    shutil.rmtree(VISITS, ignore_errors=True)
    VISITS.mkdir()
    if shots:
        (VISITS / "shots").touch()
    # A story read in the last visit leaves Feed in the next one. Without this, later builds page other stories.
    subprocess.run(["xcrun", "simctl", "uninstall", udid, BUNDLE], capture_output=True, check=True)
    tests = subprocess.Popen(
        ["xcodebuild", "test-without-building", "-xctestrun", str(next(products.glob("*.xctestrun"))),
         "-destination", f"id={udid}", "-only-testing:AIDRUITests/CompareTests", "-quiet"],
        stdout=log, stderr=subprocess.STDOUT)
    deadline = time.time() + VISIT_SECONDS
    try:
        def until(name):
            while not (VISITS / name).exists():
                if tests.poll() is not None or time.time() > deadline:
                    raise OSError(f"CompareTests never wrote {name}")
                time.sleep(0.05)

        until("begin")
        pid = newest_pid()
        began, before = time.time(), cpu_seconds(pid)
        if raw:
            began, ended = sample(pid, SECONDS, raw)
        else:
            until("end")
            ended = time.time()
        # Sampling ends after the app has: it works out the symbols last.
        used = before if raw else cpu_seconds(pid)
        if before is None or used is None:
            raise OSError("the app died during the swipes")
        if tests.wait(timeout=max(1, deadline - time.time())) != 0:
            raise OSError("CompareTests failed")
    finally:
        if tests.poll() is None:
            tests.kill()
            tests.wait()
    swipes = [tuple(map(float, line.split())) for line in (VISITS / "swipes").read_text().splitlines()]
    steps = sum(1 for start, end in swipes if start >= began and end <= ended)
    if shots:
        shots.mkdir(parents=True, exist_ok=True)
        for picture in VISITS.glob("*.png"):
            shutil.copy(picture, shots / picture.name)
    return {"cpu_ms": 1000 * (used - before) / steps, "swipes": steps,
            "driver": (VISITS / "driver").read_text().strip()}


def against(new, old):
    """How much less `new` costs than `old`, from the rounds both finished: median, range and rounds won."""
    saved = [old[n] - new[n] for n in sorted(set(old) & set(new))]
    if not saved:
        return ["", "", ""]
    middle = statistics.median(saved)
    share = 100 * middle / statistics.median(old[n] for n in sorted(set(old) & set(new)))
    return [f"{middle:.1f} ms ({share:.1f}%)", f"{min(saved):.1f} to {max(saved):.1f}",
            f"{sum(s > 0 for s in saved)} of {len(saved)}"]


def comparison(names, costs, drivers, failed):
    lines = ["## Feed paging, builds against each other (Release, one simulator)", "",
             "CPU time of the app's process for a swipe, from `ps`. Saved is the median of the differences inside a"
             f" round. Swipes were sent through: {', '.join(sorted(drivers)) or 'nothing'}.", ""]
    lines += [f"- {line}" for line in failed] + ([""] if failed else [])
    rows = []
    for index, name in enumerate(names):
        own = costs[index]
        each = ", ".join(f"{own[n]:.0f}" for n in sorted(own))
        middle = f"{statistics.median(own.values()):.1f}" if own else ""
        last = against(own, costs[index - 1]) if index else ["", "", ""]
        first = against(own, costs[0]) if index else ["", "", ""]
        rows.append([name, middle, each] + last + first)
    return lines + table(rows, ["Build", "Median ms", "Each round", "Saved against the one before", "Range", "Won",
                                "Saved against the first", "Range", "Won"]) + [""]


def compare(udid, builds, out, rounds):
    out.mkdir(parents=True, exist_ok=True)
    folders = sorted(p for p in builds.iterdir() if p.is_dir())
    names = [(builds / f"{p.name}.txt").read_text().strip() for p in folders]
    costs, drivers, failed, samples = [{} for _ in folders], set(), [], []

    def write():
        lines = comparison(names, costs, drivers, failed)
        for extra in samples:
            lines += extra + [""]
        (out / "compare.md").write_text("\n".join(lines) + "\n")
        (out / "compare.json").write_text(json.dumps({"builds": names, "cpu_ms": costs, "failed": failed}, indent=1))

    with open(out / "compare-tests.log", "w") as log:
        def one(what, index, **more):
            try:
                return visit(udid, folders[index], log, **more)
            except (OSError, subprocess.SubprocessError, ValueError, StopIteration, ZeroDivisionError) as err:
                failed.append(f"{what}, {names[index]}: {err}")
                return None

        # The first visit fills the picture cache and is not counted.
        one("warm-up", 0)
        for number in range(rounds):
            order = range(len(folders)) if number % 2 == 0 else range(len(folders) - 1, -1, -1)
            for index in order:
                cost = one(f"round {number + 1}", index, shots=None if number else out / "shots" / folders[index].name)
                if cost:
                    costs[index][number] = cost["cpu_ms"]
                    drivers.add(cost["driver"])
                write()
        for index, name in enumerate(names):
            raw = out / f"{folders[index].name}.sample.txt"
            cost = one("sample", index, raw=raw)
            if cost:
                samples.append(report(read_sample(raw), name, SECONDS, steps=cost["swipes"]))
            write()
    for line in failed:
        print(f"::warning title=iOS compare::{line}")
    return 0 if all(costs) else 1


def main():
    p = argparse.ArgumentParser()
    commands = p.add_subparsers(dest="command", required=True)
    r = commands.add_parser("run")
    r.add_argument("--udid", required=True)
    r.add_argument("--xctestrun", required=True)
    r.add_argument("--out", required=True, type=pathlib.Path)
    c = commands.add_parser("compare")
    c.add_argument("--udid", required=True)
    c.add_argument("--builds", required=True, type=pathlib.Path)
    c.add_argument("--out", required=True, type=pathlib.Path)
    c.add_argument("--rounds", type=int, default=6)
    s = commands.add_parser("report")
    s.add_argument("sample", type=pathlib.Path)
    s.add_argument("--seconds", type=float, default=SECONDS)
    s.add_argument("--cpu", type=float)
    s.add_argument("--steps", type=int)
    a = p.parse_args()
    if a.command == "report":
        print("\n".join(report(a.sample.read_text(errors="replace"), a.sample.name, a.seconds, a.cpu, a.steps)))
        return 0
    if a.command == "compare":
        return compare(a.udid, a.builds, a.out, a.rounds)
    return run(a.udid, a.xctestrun, a.out)


if __name__ == "__main__":
    sys.setrecursionlimit(20000)
    sys.exit(main())
