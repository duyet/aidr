import importlib.util
import pathlib
import unittest

spec = importlib.util.spec_from_file_location("profile_app", pathlib.Path(__file__).with_name("profile-app.py"))
profile = importlib.util.module_from_spec(spec)
spec.loader.exec_module(profile)

SAMPLE = """Call graph:
    100 Thread_1: Main Thread   DispatchQueue_<multiple>
    + 100 start  (in dyld) + 6992  [0x1]
    +   100 start_sim  (in dyld_sim) + 20  [0x2]
    +     100 __debug_main_executable_dylib_entry_point  (in AIDR.debug.dylib) + 12  [0x3]
    +       60 mach_msg2_trap  (in libsystem_kernel.dylib) + 8  [0x4]
    +       30 BriefStoryPage.body.getter  (in AIDR.debug.dylib) + 8  [0x5]
    +       ! 30 objc_msgSend  (in libobjc.A.dylib) + 8  [0x6]
    +       10 __XCTPerformOnMainRunLoop_block_invoke  (in XCTAutomationSupport) + 8  [0x7]
    +         10 objc_msgSend  (in libobjc.A.dylib) + 8  [0x8]
    400 Thread_<multiple>   DispatchQueue_2: com.apple.network.connections  (serial)
    + 390 __psynch_cvwait  (in libsystem_kernel.dylib) + 8  [0x9]
    + 10 malloc  (in libsystem_malloc.dylib) + 8  [0xa]

Total number in stack (recursive counted multiple, when >=5):
"""


class ReportTest(unittest.TestCase):
    def setUp(self):
        self.text = "\n".join(profile.report(SAMPLE, "Feed", 1, steps=1))

    def test_time_comes_from_the_main_thread_not_from_merged_lines(self):
        self.assertIn("100 samples in 1 s, 10.00 ms each", self.text)
        self.assertIn("(main thread 300, other threads 100)", self.text)

    def test_xctest_is_counted_once_and_left_out_of_the_shares(self):
        self.assertIn("accessibility and XCTest 100 ms (20%)", self.text)
        self.assertIn("| `objc_msgSend  (in libobjc.A.dylib)` | 75.0% | 300.0 ms |", self.text)
        self.assertNotIn("XCTPerform", self.text)

    def test_entry_points_belong_to_no_part(self):
        self.assertNotIn("| Dynamic linker |", self.text)
        self.assertIn("| This app's code, with all it calls | 75.0% | 300.0 ms |", self.text)


if __name__ == "__main__":
    unittest.main()
