# Reached through add_subdirectory: real facts, never the text read (its dir below must not appear anywhere).
project(LibSub LANGUAGES CXX)
add_library(lib STATIC lib.cpp)
target_include_directories(lib PUBLIC ${CMAKE_BINARY_DIR}/should_not_appear)
