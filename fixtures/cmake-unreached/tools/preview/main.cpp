#include "local.h"
#include "shared_util.h"
#include "page.h"
#include "bank.inc"
#include "stamp.h"    // a relative OUTPUT, in ${build}/tools/preview: on no include dir, so unknown (never matched by name, not even to the root's root_gen/stamp.h)
#include "sdk_only.h"
#include "mac_only.h"
#include "wrapper_only.h"
#include "s2.h"
#include "after.h"
int main() { return shared_util(); }
