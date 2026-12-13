import importlib.util
import pathlib
import unittest
from unittest.mock import Mock, patch

spec=importlib.util.spec_from_file_location("worker_server",pathlib.Path(__file__).parents[1]/"app"/"worker_server.py")
module=importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

class WorkerRetryTest(unittest.TestCase):
    def test_mutations_are_never_replayed(self):
        for op in ("order_place","order_modify","order_close"):
            executor=module.PersistentExecutor()
            executor.start=Mock(side_effect=TimeoutError("test"))
            executor.stop=Mock()
            with self.assertRaises(TimeoutError):
                executor.call({"operation":op})
            self.assertEqual(executor.start.call_count,1)

    @patch.object(module.time,"sleep")
    def test_reads_retry_once(self,_sleep):
        executor=module.PersistentExecutor()
        executor.start=Mock(side_effect=TimeoutError("test"))
        executor.stop=Mock()
        with self.assertRaises(TimeoutError):
            executor.call({"operation":"market_tick"})
        self.assertEqual(executor.start.call_count,2)

if __name__=="__main__":
    unittest.main()
