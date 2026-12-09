# A project inside the unreached one (it add_subdirectory's this): read as its own text, and the innermost project owns
# its files (critic M4).
project(inner LANGUAGES CXX)
include_directories(${CMAKE_CURRENT_SOURCE_DIR}/inner_inc)
