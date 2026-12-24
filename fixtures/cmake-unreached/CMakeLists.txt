# Loupe crawler fixture (ROADMAP Q-046 criterion 1): a root build, and beside it a CMake project the root configure
# never reaches (tools/preview), read as text only. Every line exercises one thing; see the comments.
cmake_minimum_required(VERSION 3.20)
project(Unreached LANGUAGES CXX)

add_library(core STATIC core/core.cpp)
target_include_directories(core PUBLIC core)
# A file inside the unreached project's tree that a REAL compile reaches: its configure facts win over the text read.
target_sources(core PRIVATE tools/preview/both.cpp)
# A source both builds compile: only an include EVERY real compile leaves unknown may come from the text read.
target_sources(core PRIVATE tools/bench_both.cpp)
# A reached subdirectory with a project() of its own: reached, so never read as text.
add_subdirectory(lib)
# A root output sharing a basename with a header the unreached project includes (stamp.h): a text-read file must never
# match it by name (critic M4).
add_custom_command(OUTPUT ${CMAKE_BINARY_DIR}/root_gen/stamp.h COMMAND ${CMAKE_COMMAND} -E touch ${CMAKE_BINARY_DIR}/root_gen/stamp.h)
