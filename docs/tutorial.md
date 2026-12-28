# First steps with nvs

This tutorial installs `nvs`, makes a capsule, and holds a rule with tests. You need no Rust and no C
compiler. Each step shows a command and part of its expected output.

## 1. Install nvs

If you already installed nvs, continue with step 2. Otherwise, run these commands in a fresh directory.
The installer downloads the archive for your machine and checks the archive and executable against
the published digests. It links `~/.local/bin/nvs` to the installed version.

```sh step=manual
curl -fsSL https://github.com/sigmadeltasoftware/nvs-lang-preview/releases/download/v0.3.0/install.sh -o install.sh && sh install.sh
export PATH="$HOME/.local/bin:$PATH"
```

Keep the export line in your shell profile if you need it in future sessions.

## 2. Check the version

```sh step
nvs --version
```

```text expect exit=0
nvs 0.3.0
```

## 3. Make a capsule

A capsule is a directory of `.nvs` files. `nvs new` writes a first one.

```sh step
nvs new hello
```

```text expect exit=0
json ok = true
json name = "hello"
json files = 6
```

The directory `hello` now holds `capsule.nvs`, `capsule.toml`, `main.nvs`, `main_tests.nvs`,
`README.md` and `.gitignore`. The manifest `capsule.toml` selects scoped names. Open `main.nvs`
to find `main` and `add_bonus`. The `requires` and `ensures` clauses check what goes into
`add_bonus` and what comes back. An `invariant` connects the rule to the function and its test.

## 4. Run it

`nvs run` runs `main`.

```sh step
nvs run hello
```

```text expect exit=0
Hello from hello
```

## 5. Test it

`nvs test` runs the written tests and tries generated inputs called probes. For `add_bonus`, each
admitted input must give a result that satisfies `ensures`. Several probes may try the same input.
A passing run can miss a boundary where two conditions hold at once.

```sh step
nvs test hello
```

```text expect exit=0
json tests.0.name = "bonus_points_add_up"
json tests.0.status = "pass"
json tests.1.name = "the_greeting_names_the_capsule"
json tests.1.status = "pass"
```

## 6. Add a rule with a weak test

An ultrafast invariant is a rule, the functions that it governs, and the tests that hold it. `nvs test`
runs these tests. It builds no program.

Add the file `hello/level.nvs`:

```nvs file=hello/level.nvs
/// The level of a score: one level for each 100 points.
pub fn level(score: u64) -> u64 {
    score / 100
}

invariant a_level_counts_the_hundreds {
    "level gives the number of whole hundreds in the score.";
    governs level;
    proven_by the_first_level_starts_at_zero;
}
```

Add its test, `hello/level_tests.nvs`. The test passes, but it checks only a score of 0:

```nvs file=hello/level_tests.nvs
test the_first_level_starts_at_zero {
    assert level(0) == 0;
}
```

## 7. See that the test is weak

```sh step
nvs test hello --digest
```

```text expect exit=0
json failed = 0
```

The test passes, but nobody knows yet that it holds the rule. A point change shows it: change one place
to a form that the rule forbids, and see a test fail. Write `score / 101` in `hello/level.nvs`:

```nvs file=hello/level.nvs
/// The level of a score: one level for each 100 points.
pub fn level(score: u64) -> u64 {
    score / 101
}

invariant a_level_counts_the_hundreds {
    "level gives the number of whole hundreds in the score.";
    governs level;
    proven_by the_first_level_starts_at_zero;
}
```

```sh step
nvs test hello --digest
```

```text expect exit=0
json failed = 0
```

The rule is broken and no test fails: `level(0)` is 0 for each divisor. The test has a gap.

## 8. Close the gap

Replace `hello/level_tests.nvs` with a test at the border of a level. A score of 99 refuses a smaller
divisor, a score of 100 refuses a larger one, and a score of 250 checks a later level:

```nvs file=hello/level_tests.nvs
test the_first_level_starts_at_zero {
    assert level(0) == 0;
    assert level(99) == 0;
    assert level(100) == 1;
    assert level(250) == 2;
}
```

Now the point change turns the test red:

```sh step
nvs test hello --digest
```

```text expect exit=1
json failed = 1
json failures.0.name = "the_first_level_starts_at_zero"
```

## 9. Restore the function

Write `score / 100` again:

```nvs file=hello/level.nvs
/// The level of a score: one level for each 100 points.
pub fn level(score: u64) -> u64 {
    score / 100
}

invariant a_level_counts_the_hundreds {
    "level gives the number of whole hundreds in the score.";
    governs level;
    proven_by the_first_level_starts_at_zero;
}
```

```sh step
nvs test hello --digest
```

```text expect exit=0
json failed = 0
```

The rule holds on the source, and its test fails on the point change. A tool such as Axon can keep the
point change in the repository and repeat it after each edit. This is no proof that the program is
correct: it shows the rule on the inputs that ran, and one change of one place.

The directory `hello/.nvs/` is the cache of the runs. Keep it out of version control.

## 10. Read the context of a function

`nvs context` gives the signature, the effects, the callers and callees, and the invariants of a function
with their rules and tests.

```sh step
nvs context hello level
```

```text expect exit=0
json signature = "fn level(score: u64) -> u64"
json governed_by = ["a_level_counts_the_hundreds"]
json invariants.0.tests = ["the_first_level_starts_at_zero"]
```

## Next steps

- `nvs explain --optimizations hello level` shows the facts and compiler decisions for
  `level` considered on its own. Omit `level` to follow calls from `main`. See
  [explaining optimizations](native-backend.md#explaining-optimizations) for a worked example.
- `nvs help explain` lists the options, including `--json` for tools.
- `nvs skill print core` prints the core of the guide: enough to write and test a small
  program, and the topic to read for anything else (`nvs skill print <topic>`).
- `nvs skill print` prints the full guide to the language and its checks.
- `nvs impact hello level` lists the callers of `level`, their invariants and the tests to run after an edit.
- `nvs skill print ultrafast-invariants` explains the rules, their tests and the point change.
