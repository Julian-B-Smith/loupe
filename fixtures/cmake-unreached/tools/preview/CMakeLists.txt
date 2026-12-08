# A standalone project (HORDE's tools/engine-preview, in small): it refuses to configure without an outside input.
cmake_minimum_required(VERSION 3.20)
project(preview LANGUAGES CXX)
if(NOT PREVIEW_INPUT)
  message(FATAL_ERROR "set PREVIEW_INPUT")
endif()
# A literal set() chain, as HORDE's HORDE_REPO_ROOT: the source dir, a CACHE default, and the project's own build dir.
set(REPO_ROOT ${CMAKE_CURRENT_SOURCE_DIR}/../..)
set(SHARED_DIR ${REPO_ROOT}/shared CACHE PATH "shared headers")
set(GEN_DIR ${CMAKE_BINARY_DIR}/generated)
set(PAGE_H ${GEN_DIR}/page.h)
add_custom_command(OUTPUT ${PAGE_H}
  COMMAND python3 ${CMAKE_CURRENT_SOURCE_DIR}/gen_page.py ${PAGE_H})
# One output made in both branches of an if(): taken, since every path in each command expands.
if(PREVIEW_FAST)
  add_custom_command(OUTPUT ${GEN_DIR}/bank.inc COMMAND ${CMAKE_COMMAND} -E copy $ENV{BANK} ${GEN_DIR}/bank.inc)
else()
  add_custom_command(OUTPUT ${GEN_DIR}/bank.inc COMMAND gen_bank ${GEN_DIR}/bank.inc)
endif()
# A relative OUTPUT is in the project's binary dir.
add_custom_command(OUTPUT stamp.h COMMAND ${CMAKE_COMMAND} -E touch stamp.h)
# A variable set only inside control flow: unexpandable afterwards.
if(APPLE)
  set(WRAPPER ${CMAKE_CURRENT_SOURCE_DIR}/wrapper)
endif()
add_executable(preview main.cpp sub/helper.cpp ${PAGE_H})
target_include_directories(preview PRIVATE ${GEN_DIR} ${CMAKE_CURRENT_SOURCE_DIR} ${SHARED_DIR})
# Unexpandable: the environment, and a variable set in control flow. Each path dropped and listed.
target_include_directories(preview PRIVATE $ENV{SDK_ROOT}/include ${WRAPPER}/include)
# Above the repo root: outside the repo.
include_directories(${REPO_ROOT}/../outside)
# Nested, with one unexpandable path: the whole command is dropped, so mac/ is not an include dir.
if(APPLE)
  target_include_directories(preview PRIVATE ${REPO_ROOT}/mac ${NEVER_SET}/x)
endif()
# A function body runs only when called: not read, but listed.
function(add_tool name)
  target_include_directories(${name} PRIVATE ${REPO_ROOT}/never)
endfunction()
