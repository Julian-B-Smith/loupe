#include "local.h"
#include "shared_util.h"
#include "page.h"
#include "bank.inc"
#include "stamp.h"    // a relative OUTPUT, in ${build}/tools/preview: on no include dir, so unknown (never matched by name)
#include "sdk_only.h"
#include "mac_only.h"
int main() { return shared_util(); }
