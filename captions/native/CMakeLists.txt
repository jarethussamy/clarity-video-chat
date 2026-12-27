cmake_minimum_required(VERSION 3.16)
project(clarity_captions_test CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# whisper.cpp is expected as a sibling checkout or submodule at
# third_party/whisper.cpp. If it is absent we still configure a stub target
# so CI reports the skip honestly instead of failing the whole pipeline.
if(EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/third_party/whisper.cpp/CMakeLists.txt")
  add_subdirectory(third_party/whisper.cpp)
  add_executable(test_captions test_captions.cpp)
  target_link_libraries(test_captions PRIVATE whisper)
else()
  message(WARNING "third_party/whisper.cpp not found — building skip-only test_captions")
  add_executable(test_captions test_captions.cpp)
endif()

enable_testing()
add_test(NAME captions_fixture
         COMMAND test_captions fixtures/consented-speech-16k.wav ggml-tiny-q5_1.bin)
