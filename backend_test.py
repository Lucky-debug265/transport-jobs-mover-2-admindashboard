#!/usr/bin/env python3
"""
Backend Test Script for Driver Available Jobs - Vehicle Type Filtering
Tests the GET /api/driver/available-jobs endpoint to ensure proper vehicle type filtering.
"""

import requests
import json
import base64
from datetime import datetime

# Backend URL from environment
BACKEND_URL = "https://driver-quotes-1.preview.emergentagent.com/api"

def test_driver_available_jobs_filtering():
    """Test the vehicle type filtering for driver available jobs endpoint."""
    print("🚀 Testing Driver Available Jobs - Vehicle Type Filtering")
    print("=" * 60)
    
    results = {
        "james_login": False,
        "james_available_jobs": False,
        "james_job_count": 0,
        "james_vehicle_types": [],
        "truck_driver_registration": False,
        "truck_driver_verification": False,
        "truck_driver_approval": False,
        "truck_driver_available_jobs": False,
        "truck_driver_job_count": 0,
        "truck_driver_vehicle_types": [],
        "admin_login": False,
        "filtering_working": False
    }
    
    # Test 1: Login as James (van driver)
    print("\n1️⃣ Testing James (van driver) login...")
    try:
        response = requests.post(f"{BACKEND_URL}/auth/login", json={
            "email": "james@test.com",
            "password": "Test1234!"
        })
        print(f"   Status: {response.status_code}")
        
        if response.status_code == 200:
            data = response.json()
            james_token = data.get("token")
            user_info = data.get("user", {})
            print(f"   ✅ James login successful")
            print(f"   Vehicle Type: {user_info.get('vehicle_type')}")
            print(f"   Verification Status: {user_info.get('verification_status')}")
            results["james_login"] = True
        else:
            print(f"   ❌ James login failed: {response.text}")
            return results
            
    except Exception as e:
        print(f"   ❌ James login error: {e}")
        return results
    
    # Test 2: Get available jobs for James (should only see van jobs)
    print("\n2️⃣ Testing James available jobs (should only see van jobs)...")
    try:
        headers = {"Authorization": f"Bearer {james_token}"}
        response = requests.get(f"{BACKEND_URL}/driver/available-jobs", headers=headers)
        print(f"   Status: {response.status_code}")
        
        if response.status_code == 200:
            jobs = response.json()
            results["james_available_jobs"] = True
            results["james_job_count"] = len(jobs)
            
            # Check vehicle types in jobs
            vehicle_types = [job.get("vehicle_type") for job in jobs]
            results["james_vehicle_types"] = list(set(vehicle_types))
            
            print(f"   ✅ James sees {len(jobs)} available jobs")
            print(f"   Vehicle types in jobs: {results['james_vehicle_types']}")
            
            # Verify all jobs are van jobs
            non_van_jobs = [job for job in jobs if job.get("vehicle_type") != "van"]
            if not non_van_jobs:
                print(f"   ✅ All jobs are van jobs - filtering working correctly!")
            else:
                print(f"   ❌ Found {len(non_van_jobs)} non-van jobs - filtering not working!")
                for job in non_van_jobs:
                    print(f"      - Job {job.get('id', 'unknown')}: {job.get('vehicle_type')}")
        else:
            print(f"   ❌ Failed to get James available jobs: {response.text}")
            
    except Exception as e:
        print(f"   ❌ James available jobs error: {e}")
    
    # Test 3: Register new truck driver
    print("\n3️⃣ Registering new truck driver...")
    try:
        response = requests.post(f"{BACKEND_URL}/auth/register", json={
            "email": "truckdriver@test.com",
            "password": "Test1234!",
            "full_name": "Truck",
            "surname": "Driver",
            "country": "South Africa",
            "province": "Gauteng",
            "user_type": "driver",
            "terms_accepted": True,
            "physical_address": "123 Test Street, Johannesburg"
        })
        print(f"   Status: {response.status_code}")
        
        if response.status_code == 200:
            data = response.json()
            truck_driver_token = data.get("token")
            truck_driver_id = data.get("user", {}).get("id")
            print(f"   ✅ Truck driver registered successfully")
            print(f"   Driver ID: {truck_driver_id}")
            results["truck_driver_registration"] = True
        else:
            print(f"   ❌ Truck driver registration failed: {response.text}")
            return results
            
    except Exception as e:
        print(f"   ❌ Truck driver registration error: {e}")
        return results
    
    # Test 4: Submit verification for truck driver
    print("\n4️⃣ Submitting truck driver verification...")
    try:
        headers = {"Authorization": f"Bearer {truck_driver_token}"}
        
        # Use minimal base64 data for testing
        test_base64 = "data:image/png;base64,iVBORw0KGgo="
        
        response = requests.post(f"{BACKEND_URL}/driver/verify", 
            headers=headers,
            json={
                "vehicle_type": "truck",
                "license_doc": test_base64,
                "roadworthy_doc": test_base64,
                "police_clearance_doc": test_base64,
                "id_doc": test_base64,
                "profile_photo": test_base64,
                "phone": "+27123456789",
                "license_plate": "TRK123GP",
                "vehicle_photo": test_base64
            }
        )
        print(f"   Status: {response.status_code}")
        
        if response.status_code == 200:
            print(f"   ✅ Truck driver verification submitted")
            results["truck_driver_verification"] = True
        else:
            print(f"   ❌ Truck driver verification failed: {response.text}")
            return results
            
    except Exception as e:
        print(f"   ❌ Truck driver verification error: {e}")
        return results
    
    # Test 5: Admin login
    print("\n5️⃣ Admin login for driver approval...")
    try:
        response = requests.post(f"{BACKEND_URL}/auth/admin/login", json={
            "email": "moverinfo1@gmail.com",
            "password": "QA96LYnQizfV@NY"
        })
        print(f"   Status: {response.status_code}")
        
        if response.status_code == 200:
            data = response.json()
            admin_token = data.get("token")
            print(f"   ✅ Admin login successful")
            results["admin_login"] = True
        else:
            print(f"   ❌ Admin login failed: {response.text}")
            return results
            
    except Exception as e:
        print(f"   ❌ Admin login error: {e}")
        return results
    
    # Test 6: Approve truck driver
    print("\n6️⃣ Approving truck driver...")
    try:
        headers = {"Authorization": f"Bearer {admin_token}"}
        response = requests.post(f"{BACKEND_URL}/admin/drivers/{truck_driver_id}/approve", headers=headers)
        print(f"   Status: {response.status_code}")
        
        if response.status_code == 200:
            print(f"   ✅ Truck driver approved successfully")
            results["truck_driver_approval"] = True
        else:
            print(f"   ❌ Truck driver approval failed: {response.text}")
            return results
            
    except Exception as e:
        print(f"   ❌ Truck driver approval error: {e}")
        return results
    
    # Test 7: Login as truck driver and check available jobs
    print("\n7️⃣ Testing truck driver available jobs (should only see truck jobs)...")
    try:
        # Login as truck driver
        response = requests.post(f"{BACKEND_URL}/auth/login", json={
            "email": "truckdriver@test.com",
            "password": "Test1234!"
        })
        
        if response.status_code == 200:
            data = response.json()
            truck_token = data.get("token")
            user_info = data.get("user", {})
            print(f"   ✅ Truck driver login successful")
            print(f"   Vehicle Type: {user_info.get('vehicle_type')}")
            print(f"   Verification Status: {user_info.get('verification_status')}")
            
            # Get available jobs for truck driver
            headers = {"Authorization": f"Bearer {truck_token}"}
            response = requests.get(f"{BACKEND_URL}/driver/available-jobs", headers=headers)
            print(f"   Available jobs status: {response.status_code}")
            
            if response.status_code == 200:
                jobs = response.json()
                results["truck_driver_available_jobs"] = True
                results["truck_driver_job_count"] = len(jobs)
                
                # Check vehicle types in jobs
                vehicle_types = [job.get("vehicle_type") for job in jobs]
                results["truck_driver_vehicle_types"] = list(set(vehicle_types))
                
                print(f"   ✅ Truck driver sees {len(jobs)} available jobs")
                print(f"   Vehicle types in jobs: {results['truck_driver_vehicle_types']}")
                
                # Verify all jobs are truck jobs
                non_truck_jobs = [job for job in jobs if job.get("vehicle_type") != "truck"]
                if not non_truck_jobs:
                    print(f"   ✅ All jobs are truck jobs - filtering working correctly!")
                else:
                    print(f"   ❌ Found {len(non_truck_jobs)} non-truck jobs - filtering not working!")
                    for job in non_truck_jobs:
                        print(f"      - Job {job.get('id', 'unknown')}: {job.get('vehicle_type')}")
            else:
                print(f"   ❌ Failed to get truck driver available jobs: {response.text}")
        else:
            print(f"   ❌ Truck driver login failed: {response.text}")
            
    except Exception as e:
        print(f"   ❌ Truck driver available jobs error: {e}")
    
    # Final Analysis
    print("\n" + "=" * 60)
    print("📊 FINAL ANALYSIS")
    print("=" * 60)
    
    # Check if filtering is working correctly
    james_only_van = all(vt == "van" for vt in results["james_vehicle_types"]) if results["james_vehicle_types"] else True
    truck_only_truck = all(vt == "truck" for vt in results["truck_driver_vehicle_types"]) if results["truck_driver_vehicle_types"] else True
    
    results["filtering_working"] = james_only_van and truck_only_truck
    
    print(f"✅ James (van driver) login: {'PASS' if results['james_login'] else 'FAIL'}")
    print(f"✅ James available jobs: {'PASS' if results['james_available_jobs'] else 'FAIL'}")
    print(f"   - Job count: {results['james_job_count']}")
    print(f"   - Vehicle types: {results['james_vehicle_types']}")
    print(f"   - Only van jobs: {'PASS' if james_only_van else 'FAIL'}")
    
    print(f"✅ Truck driver registration: {'PASS' if results['truck_driver_registration'] else 'FAIL'}")
    print(f"✅ Truck driver verification: {'PASS' if results['truck_driver_verification'] else 'FAIL'}")
    print(f"✅ Admin login: {'PASS' if results['admin_login'] else 'FAIL'}")
    print(f"✅ Truck driver approval: {'PASS' if results['truck_driver_approval'] else 'FAIL'}")
    print(f"✅ Truck driver available jobs: {'PASS' if results['truck_driver_available_jobs'] else 'FAIL'}")
    print(f"   - Job count: {results['truck_driver_job_count']}")
    print(f"   - Vehicle types: {results['truck_driver_vehicle_types']}")
    print(f"   - Only truck jobs: {'PASS' if truck_only_truck else 'FAIL'}")
    
    print(f"\n🎯 VEHICLE TYPE FILTERING: {'✅ WORKING' if results['filtering_working'] else '❌ NOT WORKING'}")
    
    if results["filtering_working"]:
        print("\n🎉 SUCCESS: Vehicle type filtering is working correctly!")
        print("   - Van drivers only see van jobs")
        print("   - Truck drivers only see truck jobs")
        print("   - Cross-vehicle type jobs are properly filtered out")
    else:
        print("\n⚠️  ISSUE: Vehicle type filtering has problems!")
        if not james_only_van:
            print("   - James (van driver) is seeing non-van jobs")
        if not truck_only_truck:
            print("   - Truck driver is seeing non-truck jobs")
    
    return results

if __name__ == "__main__":
    test_driver_available_jobs_filtering()