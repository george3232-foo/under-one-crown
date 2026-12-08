// Bake directional diffuse probes from the exact instanced tree with Embree 4.
#include <embree4/rtcore.h>
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <fstream>
#include <iostream>
#include <limits>
#include <stdexcept>
#include <vector>

using Vec3 = std::array<float, 3>;
using Cube = std::array<Vec3, 6>;
constexpr float pi = 3.14159265358979323846f;
constexpr unsigned sampleCount = 256;
constexpr int nx = 83, ny = 35, nz = 81;
constexpr Vec3 minimum = {-33.0f, -1.2f, -32.0f};
constexpr Vec3 maximum = {33.0f, 26.0f, 32.0f};
constexpr float range = 1.5f;

template<class T>
void read(std::istream& file, T* data, size_t count) {
    if (!file.read(reinterpret_cast<char*>(data), count * sizeof(T)))
        throw std::runtime_error("Truncated probe input");
}

struct Image {
    uint32_t width, height;
    std::vector<Vec3> pixels;

    explicit Image(std::istream& input) {
        read(input, &width, 1);
        read(input, &height, 1);
        pixels.resize(size_t(width) * height);
        read(input, pixels.data(), pixels.size());
    }

    Vec3 sample(float u, float v) const {
        int x = std::clamp(int(u * width), 0, int(width) - 1);
        int y = std::clamp(int(v * height), 0, int(height) - 1);
        return pixels[size_t(y) * width + x];
    }
};

RTCScene loadScene(RTCDevice device, const char* filename, std::vector<uint32_t>& kinds) {
    std::ifstream input(filename, std::ios::binary);
    uint32_t meshCount;
    read(input, &meshCount, 1);
    RTCScene world = rtcNewScene(device);
    for (uint32_t mesh = 0; mesh < meshCount; ++mesh) {
        std::array<uint32_t, 4> header;
        read(input, header.data(), header.size());
        auto [vertices, triangles, instances, kind] = header;
        RTCScene prototype = rtcNewScene(device);
        RTCGeometry geometry = rtcNewGeometry(device, RTC_GEOMETRY_TYPE_TRIANGLE);
        auto* points = static_cast<float*>(rtcSetNewGeometryBuffer(
            geometry, RTC_BUFFER_TYPE_VERTEX, 0, RTC_FORMAT_FLOAT3, 12, vertices));
        auto* faces = static_cast<uint32_t*>(rtcSetNewGeometryBuffer(
            geometry, RTC_BUFFER_TYPE_INDEX, 0, RTC_FORMAT_UINT3, 12, triangles));
        read(input, points, 3 * vertices);
        read(input, faces, 3 * triangles);
        rtcCommitGeometry(geometry);
        rtcAttachGeometry(prototype, geometry);
        rtcReleaseGeometry(geometry);
        rtcCommitScene(prototype);
        for (uint32_t i = 0; i < instances; ++i) {
            std::array<float, 12> transform;
            read(input, transform.data(), transform.size());
            RTCGeometry instance = rtcNewGeometry(device, RTC_GEOMETRY_TYPE_INSTANCE);
            rtcSetGeometryInstancedScene(instance, prototype);
            rtcSetGeometryTransform(instance, 0, RTC_FORMAT_FLOAT3X4_ROW_MAJOR, transform.data());
            rtcCommitGeometry(instance);
            unsigned id = rtcAttachGeometry(world, instance);
            if (id >= kinds.size()) kinds.resize(id + 1);
            kinds[id] = kind;
            rtcReleaseGeometry(instance);
        }
        rtcReleaseScene(prototype);
    }
    rtcCommitScene(world);
    return world;
}

Vec3 skyRadiance(const Image& sky, const Vec3& direction) {
    // The physical-sky panorama is oriented toward Blender +Y at the center.
    float u = 0.5f - std::atan2(-direction[0], -direction[2]) / (2 * pi);
    float v = 0.5f + std::asin(direction[1]) / pi;
    return sky.sample(u, v);
}

void integrate(Cube& cube, const Vec3& ray, const Vec3& radiance) {
    for (int axis = 0; axis < 3; ++axis) {
        Vec3& lobe = cube[axis * 2 + (ray[axis] < 0)];
        float weight = std::abs(ray[axis]) * 4.0f / sampleCount;
        for (int channel = 0; channel < 3; ++channel)
            lobe[channel] += radiance[channel] * weight;
    }
}

Vec3 trace(RTCScene scene, const std::vector<uint32_t>& kinds, const Image& ground,
           const Vec3& origin, const Vec3& direction, const Vec3& sky) {
    RTCRayHit hit = {};
    hit.ray.org_x = origin[0]; hit.ray.org_y = origin[1]; hit.ray.org_z = origin[2];
    hit.ray.dir_x = direction[0]; hit.ray.dir_y = direction[1]; hit.ray.dir_z = direction[2];
    hit.ray.tnear = 0.04f;
    hit.ray.tfar = 325.0f;
    hit.ray.mask = 0xFFFFFFFF;
    hit.hit.geomID = RTC_INVALID_GEOMETRY_ID;
    hit.hit.instID[0] = RTC_INVALID_GEOMETRY_ID;
    rtcIntersect1(scene, &hit);
    if (hit.hit.geomID == RTC_INVALID_GEOMETRY_ID) return sky;

    uint32_t kind = kinds[hit.hit.instID[0]];
    if (kind == 1) {
        float x = origin[0] + direction[0] * hit.ray.tfar;
        float z = origin[2] + direction[2] * hit.ray.tfar;
        Vec3 light = ground.sample((x + 58.0f) / 124.0f, (52.0f - z) / 124.0f);
        return {light[0] * 0.142f, light[1] * 0.115f, light[2] * 0.071f};
    }
    // One low-energy bounce from bark or dense foliage; direct shadows are evaluated separately.
    return kind == 2 ? Vec3{0.036f, 0.048f, 0.021f} : Vec3{0.047f, 0.039f, 0.028f};
}

int main(int argc, char** argv) try {
    if (argc != 5) throw std::runtime_error("Usage: bake-probes probe-scene.bin lighting.bin probes.raw probes.json");
    std::ifstream lighting(argv[2], std::ios::binary);
    const Image sky(lighting), ground(lighting);
    RTCDevice device = rtcNewDevice(nullptr);
    if (!device) throw std::runtime_error("Could not initialize Embree");
    std::vector<uint32_t> kinds;
    RTCScene scene = loadScene(device, argv[1], kinds);
    if (rtcGetDeviceError(device) != RTC_ERROR_NONE) throw std::runtime_error("Embree scene construction failed");
    std::cout << kinds.size() << " traced instances\n" << std::flush;

    std::array<Vec3, sampleCount> rays, colors;
    Cube unobstructed = {};
    for (unsigned i = 0; i < sampleCount; ++i) {
        float y = 1.0f - 2.0f * (i + 0.5f) / sampleCount;
        float radius = std::sqrt(1 - y * y);
        float turn = i * 2.39996323f;
        rays[i] = {radius * std::cos(turn), y, radius * std::sin(turn)};
        colors[i] = skyRadiance(sky, rays[i]);
        integrate(unobstructed, rays[i], y > 0 ? colors[i] : Vec3{0.140f, 0.108f, 0.055f});
    }

    // Tile six RGB lobes across one RGBA volume. Square-root encoding preserves shadow precision.
    std::vector<uint8_t> pixels(size_t(3 * nx) * ny * (2 * nz) * 4, 255);
    #pragma omp parallel for schedule(dynamic)
    for (int z = 0; z < nz; ++z) {
        for (int y = 0; y < ny; ++y) {
            for (int x = 0; x < nx; ++x) {
                Vec3 origin = {
                    std::lerp(minimum[0], maximum[0], float(x) / (nx - 1)),
                    std::lerp(minimum[1], maximum[1], float(y) / (ny - 1)),
                    std::lerp(minimum[2], maximum[2], float(z) / (nz - 1)),
                };
                Cube lobes = {};
                for (unsigned i = 0; i < sampleCount; ++i)
                    integrate(lobes, rays[i], trace(scene, kinds, ground, origin, rays[i], colors[i]));
                for (int i = 0; i < 6; ++i) {
                    size_t index = ((size_t(z + (i / 3) * nz) * ny + y) * (3 * nx) + x + (i % 3) * nx) * 4;
                    for (int channel = 0; channel < 3; ++channel)
                        pixels[index + channel] = std::lround(255 * std::sqrt(std::clamp(lobes[i][channel] / range, 0.0f, 1.0f)));
                }
            }
        }
    }
    rtcReleaseScene(scene);
    rtcReleaseDevice(device);

    std::ofstream raw(argv[3], std::ios::binary);
    raw.write(reinterpret_cast<const char*>(pixels.data()), pixels.size());
    std::ofstream info(argv[4]);
    auto vector = [&info](const Vec3& v) { info << '[' << v[0] << ',' << v[1] << ',' << v[2] << ']'; };
    info << "{\"dims\":[" << nx << ',' << ny << ',' << nz << "],\"min\":";
    vector(minimum);
    info << ",\"max\":";
    vector(maximum);
    info << ",\"range\":" << range << ",\"open\":[";
    for (int i = 0; i < 6; ++i) {
        if (i) info << ',';
        vector(unobstructed[i]);
    }
    info << "]}\n";
    if (!raw || !info) throw std::runtime_error("Could not write probes");
    std::cout << nx * ny * nz << " directional probe positions\n";
} catch (const std::exception& error) {
    std::cerr << error.what() << '\n';
    return 1;
}
