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
# Unexpandable: the environment, and a variable set in control flow. Each path dropped and listed. The headers exist
# where a wrong expansion would find them: tools/preview/sdk (an empty $ENV) and tools/preview/wrapper/include.
target_include_directories(preview PRIVATE ${CMAKE_CURRENT_SOURCE_DIR}/sdk$ENV{SDK_SUFFIX} ${WRAPPER}/include)
# An empty CACHE default is for the command line to fill: never the absolute /extra (critic M1).
set(EXTRA_DIR "" CACHE PATH "extra headers")
include_directories(${EXTRA_DIR}/extra)
# Above the repo root: outside the repo.
include_directories(${REPO_ROOT}/../outside)
# Nested, with one unexpandable path: the whole command is dropped, so mac/ is not an include dir.
if(APPLE)
  target_include_directories(preview PRIVATE ${REPO_ROOT}/mac ${NEVER_SET}/x)
endif()
# A function that changes a variable in its caller: from each CALL on, the variable is unknown (critic H1), even though
# the variable is set after the definition. shared2/s2.h exists, so a missed taint would find it.
function(point_elsewhere)
  set(SHARED2 ${CMAKE_CURRENT_SOURCE_DIR}/elsewhere PARENT_SCOPE)
endfunction()
set(SHARED2 ${REPO_ROOT}/shared2)
point_elsewhere()
target_include_directories(preview PRIVATE ${SHARED2})
# CMake code this read does not follow: each call listed (critic H1).
include(${CMAKE_CURRENT_SOURCE_DIR}/helpers.cmake)
add_subdirectory(inner)
# An OUTPUT that is a tracked file is that file (critic M2); one above the repo root is external.
add_custom_command(OUTPUT ${CMAKE_CURRENT_SOURCE_DIR}/checked_in.h COMMAND ${CMAKE_COMMAND} -E touch checked_in.h)
add_custom_command(OUTPUT ${REPO_ROOT}/../outside_out.h COMMAND ${CMAKE_COMMAND} -E touch outside_out.h)
# A function body runs only when called: not read, but listed.
function(add_tool name)
  target_include_directories(${name} PRIVATE ${REPO_ROOT}/never)
endfunction()
# Files made in the build tree at configure time (HORDE's choc-patched copy): not read, each listed (critic H1).
execute_process(COMMAND ${CMAKE_COMMAND} -E copy_directory ${REPO_ROOT}/shared ${GEN_DIR}/copied)
file(COPY ${REPO_ROOT}/shared DESTINATION ${GEN_DIR}/copied2)
# CMake stops at a top-level return(): nothing after it is read (critic L2).
return()
include_directories(${REPO_ROOT}/after_return)
