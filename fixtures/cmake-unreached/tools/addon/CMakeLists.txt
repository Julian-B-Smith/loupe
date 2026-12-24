# A fragment: added by tools/preview, never by the root (HORDE's tools/rack, in small).
get_filename_component(ADDON_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/../.." REALPATH)
set(ADDON_HIDDEN ${ADDON_ROOT})
target_include_directories(addon_iface INTERFACE "${ADDON_ROOT}/addon_inc")
# Its include dir is read at a call, with the caller's variables; a parameter is never expanded (never/never.h exists).
function(addon_library name)
  add_library(${name} STATIC addon.cpp)
  target_include_directories(${name} PRIVATE "${ADDON_ROOT}/fn_inc" "${ADDON_ROOT}/${name}")
endfunction()
function(addon_uncalled name)
  target_include_directories(${name} PRIVATE "${ADDON_ROOT}/uncalled")
endfunction()
# Variables handed to the project that adds this, as HORDE's tools/rack does.
foreach(v ADDON_ROOT)
  set(${v} "${${v}}" PARENT_SCOPE)
endforeach()
