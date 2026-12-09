# binary-submodule

Crawler fixture for Loupe (ROADMAP Q-046 criterion 2). No build: a tracked binary the code names (`web/logo.png`,
named by `web/index.html`), and a submodule `.gitmodules` declares (`libs/sdk`) whose directory is not checked out
(git keeps no empty directory), included from `main.cpp` and `src/x.cpp`.
