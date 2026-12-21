Rules for this fix:
1. This folder is a disposable copy of one test suite. Edit the files here directly. Flake Watch reads your diff, runs every test order in fresh processes, and only then opens a pull request that SonarQube must pass.
2. Make the smallest change that removes the shared state, so every test passes alone and in every order.
3. Keep every test name, assertion and expected value. Never skip, delete, focus or weaken a test. In a test file, only add lines, such as cleanup with t.after(): every existing line stays as it is, in its place, and is not wrapped in try, if or a new function. Keep new lines independent of variables declared inside the original test or hook. Do not mock or stub code, change test options, or replace assert or expect.
4. Edit existing JavaScript files only. Do not add, delete or rename files, and do not change dependencies or configuration.
5. Stay inside this folder. Reading or writing anything outside it ends the run.
6. You do not need to run the tests. When you are done, reply with one sentence that names the file you changed and why.
