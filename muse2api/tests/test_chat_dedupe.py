import os
import sys
import unittest

_REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(_REPO_ROOT, "src"))

from muse2api.chat_dedupe import is_duplicate_message, is_near_duplicate_message


class ChatDedupeTests(unittest.TestCase):
    def test_identical_and_similar_greeting_messages_are_duplicates(self):
        first = "你好，Regina。今天想继续推进第001章，还是先构思一个新的画面或视频想法？"
        variant = "你好，Regina。我在，想继续打磨第001章的画面，还是先聊聊新的创作想法？"
        self.assertTrue(is_near_duplicate_message(first, first))
        self.assertTrue(is_near_duplicate_message(first, variant))
        self.assertTrue(is_duplicate_message(variant, [first]))

    def test_distinct_multi_part_messages_are_kept(self):
        first = "嗨 Gomez，我是你的个人智能体，不只是普通的助手。"
        second = "你想叫我什么名字？你以后随时可以改。"
        self.assertFalse(is_near_duplicate_message(second, first))
        self.assertFalse(is_duplicate_message(second, [first]))
        self.assertTrue(is_duplicate_message("   ", [first]))


if __name__ == "__main__":
    unittest.main()
